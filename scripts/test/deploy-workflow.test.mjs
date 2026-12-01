// Security invariants of .github/workflows/deploy.yml.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  assertActionlint,
  assertCredentialsStayInTheirStep,
  assertQuiet,
  assertReadOnly,
  assertScriptsExist,
  loadWorkflow,
  onlyCommand,
} from './lib/workflow-security.mjs';

const workflow = loadWorkflow('deploy.yml');

const PULL = onlyCommand('npx coffer media pull');
const DEPLOY = onlyCommand('npx (?:--yes )?"?wrangler@\\S+ pages deploy');

/** The secrets of the deployment, each with the commands that use it. */
const SECRETS = {
  CLOUDFLARE_API_TOKEN: [DEPLOY],
  CLOUDFLARE_ACCOUNT_ID: [PULL, DEPLOY],
  R2_ACCESS_KEY_ID: [PULL],
  R2_SECRET_ACCESS_KEY: [PULL],
};

test('secrets appear only in the env of the step that uses them', () => {
  const allowed = Object.fromEntries(Object.entries(SECRETS).map(([name, commands]) => [name, { value: `\${{ secrets.${name} }}`, commands }]));
  const used = assertCredentialsStayInTheirStep(workflow, allowed);
  assert.deepEqual(used.sort(), Object.keys(SECRETS).sort());
  for (const [id, job] of Object.entries(workflow.jobs)) {
    assert.equal(/** @type {any} */ (job).secrets, undefined, `the job "${id}" passes no secrets on`);
  }
});

test('workflow_call declares exactly the secrets that the steps use, as required', () => {
  const declared = workflow.on.workflow_call.secrets;
  assert.deepEqual(Object.keys(declared).sort(), Object.keys(SECRETS).sort());
  for (const name of Object.keys(declared)) assert.equal(declared[name].required, true, name);
});

test('the permissions are read-only', () => {
  assertReadOnly(workflow);
});

test('only a run on main deploys: every job is guarded against other refs', () => {
  const jobs = Object.entries(workflow.jobs);
  assert.ok(jobs.length > 0);
  for (const [id, job] of jobs) assert.equal(/** @type {any} */ (job).if, "github.ref == 'refs/heads/main'", id);
});

test('nothing prints the environment or turns on tracing or debug output', () => {
  assertQuiet(workflow);
});

test('every script the workflow runs exists', () => {
  assertScriptsExist(workflow);
});

test('actionlint finds nothing, when it is installed', (t) => {
  assertActionlint(t, ['deploy.yml']);
});
