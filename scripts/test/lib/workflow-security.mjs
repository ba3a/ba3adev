// Security invariants of the GitHub workflows, shared by the workflow tests. The workflows cannot
// run here, so the checks read the parsed YAML.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const root = fileURLToPath(new URL('../../..', import.meta.url));

/** The only way a workflow may call the deployment. A local path means the same commit. */
export const DEPLOY_CALL = './.github/workflows/deploy.yml';

/**
 * A command that runs `program` and nothing else: no chain, pipe, redirect or substitution.
 *
 * @param {string} program The start of the command, as a regular expression.
 * @returns {RegExp}
 */
export function onlyCommand(program) {
  return new RegExp(`^${program}(?!\\S)[^;&|<>()\`\\n]*$`);
}

/**
 * @param {string} name The file name of a workflow.
 * @returns {string}
 */
function pathOf(name) {
  return join(root, '.github', 'workflows', name);
}

/**
 * @param {string} name
 * @returns {Record<string, any>}
 */
export function loadWorkflow(name) {
  return parse(readFileSync(pathOf(name), 'utf8'));
}

/**
 * @param {unknown} node
 * @param {string[]} [path]
 * @returns {Generator<{ path: string[], value: unknown }>} Every entry of every mapping and list.
 */
function* entries(node, path = []) {
  if (typeof node !== 'object' || node === null) return;
  for (const [key, value] of Object.entries(node)) {
    const at = [...path, key];
    yield { path: at, value };
    yield* entries(value, at);
  }
}

/**
 * @param {string[]} path
 * @param {string} value
 * @returns {string[]} The GitHub expressions of a value. An `if` is an expression as a whole.
 */
function expressions(path, value) {
  if (path.at(-1) === 'if') return [value];
  return [...value.matchAll(/\$\{\{([\s\S]*?)\}\}/g)].map((match) => match[1]);
}

const CREDENTIAL = /\bsecrets\b|\bgithub\s*(\.\s*token\b|\[\s*'token'\s*\])/i;

/**
 * Asserts that each secret or token is only in the `env` of a step that uses it, and that no
 * checkout leaves the token on disk for later steps.
 *
 * @param {Record<string, any>} workflow
 * @param {Record<string, { value: string, commands: RegExp[] }>} allowed By variable name: the one
 *   permitted value, and the commands that use it.
 * @returns {string[]} The variables that carry a credential, without duplicates.
 */
export function assertCredentialsStayInTheirStep(workflow, allowed) {
  /** @type {Set<string>} */
  const used = new Set();
  for (const { path, value } of entries(workflow)) {
    if (typeof value !== 'string' || !expressions(path, value).some((expression) => CREDENTIAL.test(expression))) continue;
    const at = path.join('.');
    const [scope, job, list, index, field, variable] = path;
    assert.ok(path.length === 6 && scope === 'jobs' && list === 'steps' && field === 'env', `${at}: a credential belongs in the env of a step`);
    assert.ok(Object.hasOwn(allowed, variable), `${at}: no step may receive ${variable}`);
    assert.equal(value, allowed[variable].value, `${at}: a plain reference to the credential of this name`);
    const command = String(workflow.jobs[job].steps[Number(index)].run ?? '').trim();
    assert.ok(allowed[variable].commands.some((pattern) => pattern.test(command)), `${at}: the step does not only run a command that uses ${variable}`);
    assert.ok(!command.includes(variable), `${at}: the command does not expand ${variable}`);
    used.add(variable);
  }
  for (const { path, value } of entries(workflow)) {
    const step = /** @type {any} */ (value);
    if (!String(step?.uses ?? '').startsWith('actions/checkout@')) continue;
    assert.equal(step.with?.['persist-credentials'], false, `${path.join('.')}: the checkout does not keep the token`);
  }
  return [...used];
}

/**
 * @param {unknown} permissions
 * @returns {string[]} The scopes that give more than read access.
 */
function writeScopes(permissions) {
  if (permissions === undefined) return [];
  if (typeof permissions !== 'object' || permissions === null) return permissions === 'read-all' ? [] : [String(permissions)];
  return Object.entries(permissions)
    .filter(([, access]) => access !== 'read' && access !== 'none')
    .map(([scope]) => scope);
}

/**
 * @param {Record<string, any>} workflow
 * @param {Record<string, string[]>} [writers] By job id: the scopes that the job may write.
 */
export function assertReadOnly(workflow, writers = {}) {
  assert.notEqual(workflow.permissions, undefined, 'the workflow replaces the default permissions of the repository');
  assert.deepEqual(writeScopes(workflow.permissions), [], 'the permissions of the workflow are read-only');
  for (const [id, job] of Object.entries(workflow.jobs)) {
    const extra = writeScopes(/** @type {any} */ (job).permissions).filter((scope) => !writers[id]?.includes(scope));
    assert.deepEqual(extra, [], `the job "${id}" writes more than it may`);
  }
}

const OUTPUT = [
  { what: 'tracing', pattern: /\bset\b[^\n;&|]*\s-[a-zA-Z]*x|\bxtrace\b|\b(?:bash|sh|zsh)\b[^\n;&|]*\s-[a-zA-Z]*x\b/ },
  { what: 'a dump of the environment', pattern: /\bprintenv\b|\bcompgen\b|\/environ\b|process\.env|\b(?:export|declare|typeset)\s+-[a-z]*p\b|(?:^|[;&|(])[ \t]*(?:env(?:[ \t]+-\S+)*|set|export|declare)[ \t]*(?=$|[;&|)>])/m },
  { what: 'a printed variable', pattern: /\b(?:echo|printf)\b[^\n]*\$/ },
  { what: 'debug output', pattern: /--verbose|--debug|--trace|--log-?level|\bcurl\b[^\n]*\s-[a-zA-Z]*v\b|\b(?:DEBUG|TRACE|VERBOSE)\b|_(?:DEBUG|TRACE|VERBOSE)\b|WRANGLER_LOG|GIT_TRACE/i },
];

const DEBUG_SETTING = /debug|trace|verbose|log_?level|WRANGLER_LOG/i;

/**
 * Asserts that nothing prints the environment, and nothing turns on tracing or debug output.
 *
 * @param {Record<string, any>} workflow
 */
export function assertQuiet(workflow) {
  for (const { path, value } of entries(workflow)) {
    const at = path.join('.');
    const key = path.at(-1) ?? '';
    const parent = path.at(-2);
    if (parent === 'env' || parent === 'with') assert.doesNotMatch(key, DEBUG_SETTING, `${at}: a debug setting`);
    if (typeof value !== 'string') continue;
    for (const expression of expressions(path, value)) {
      assert.doesNotMatch(expression, /toJSON\(\s*(env|github|secrets)\s*\)/i, `${at}: a whole context`);
    }
    if (key !== 'run' && key !== 'shell') continue;
    const commands = value.replace(/^\s*#.*$/gm, '');
    for (const { what, pattern } of OUTPUT) assert.doesNotMatch(commands, pattern, `${at}: ${what}`);
  }
}

/**
 * Asserts that every script file and npm script that a command of the workflow names exists.
 *
 * @param {Record<string, any>} workflow
 */
export function assertScriptsExist(workflow) {
  const commands = [...entries(workflow)]
    .filter(({ path, value }) => path.at(-1) === 'run' && typeof value === 'string')
    .map(({ value }) => String(value).replace(/^\s*#.*$/gm, ''))
    .join('\n');
  const files = [
    ...commands.matchAll(/(?<![\w./$-])(?:\.\/)?((?:[\w.-]+\/)+[\w.-]+\.(?:mjs|cjs|js|sh))(?![\w.-])/g),
    ...commands.matchAll(/\bnode\s+(?:-\S+\s+)*["']?([\w./-]+\.(?:mjs|cjs|js))\b/g),
  ].map((match) => match[1]);
  assert.ok(files.length > 0, 'the workflow runs at least one script');
  for (const file of files) assert.ok(existsSync(join(root, file)), `${file} exists`);
  const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts;
  for (const [, name] of commands.matchAll(/\bnpm\s+run(?:-script)?\s+([\w:][\w:.-]*)/g)) {
    assert.ok(Object.hasOwn(scripts, name), `package.json has the script "${name}"`);
  }
}

/**
 * Runs `actionlint` when it is installed. It is never downloaded.
 *
 * @param {import('node:test').TestContext} t
 * @param {string[]} names
 */
export function assertActionlint(t, names) {
  const result = spawnSync('actionlint', names.map(pathOf), { encoding: 'utf8' });
  if (/** @type {NodeJS.ErrnoException | undefined} */ (result.error)?.code === 'ENOENT') {
    t.skip('actionlint is not installed');
    return;
  }
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
}
