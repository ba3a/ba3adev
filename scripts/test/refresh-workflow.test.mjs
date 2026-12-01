// Security invariants of .github/workflows/refresh.yml and keepalive.yml.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEPLOY_CALL,
  assertActionlint,
  assertCredentialsStayInTheirStep,
  assertQuiet,
  assertReadOnly,
  assertScriptsExist,
  loadWorkflow,
  onlyCommand,
} from './lib/workflow-security.mjs';

const NAMES = ['refresh.yml', 'keepalive.yml'];
const workflows = NAMES.map((name) => ({ name, workflow: loadWorkflow(name) }));
const refresh = workflows[0].workflow;

/**
 * @param {Record<string, any>} workflow
 * @returns {Array<[string, Record<string, any>]>}
 */
function jobsOf(workflow) {
  return Object.entries(workflow.jobs);
}

test('the only credential is the keepalive token, in the env of the step that uses it', () => {
  const token = { value: '${{ github.token }}', commands: [onlyCommand('node scripts/keepalive\\.mjs')] };
  for (const { name, workflow } of workflows) {
    assert.deepEqual(assertCredentialsStayInTheirStep(workflow, { GH_TOKEN: token }), ['GH_TOKEN'], name);
  }
});

test('secrets are passed on only by refresh.yml, to deploy.yml, with "inherit"', () => {
  const passing = workflows.flatMap(({ name, workflow }) =>
    jobsOf(workflow)
      .filter(([, job]) => job.secrets !== undefined)
      .map(([id, job]) => ({ name, id, uses: job.uses, secrets: job.secrets })),
  );
  assert.deepEqual(passing, [{ name: 'refresh.yml', id: 'deploy', uses: DEPLOY_CALL, secrets: 'inherit' }]);
});

test('the permissions are read-only, except for the keepalive jobs, which may write to Actions', () => {
  for (const { workflow } of workflows) assertReadOnly(workflow, { keepalive: ['actions'] });
});

test('only a run on main deploys: the one way to deploy is to call deploy.yml', () => {
  assert.equal(refresh.jobs.deploy.uses, DEPLOY_CALL);
  for (const { name, workflow } of workflows) {
    for (const [id, job] of jobsOf(workflow)) {
      if (job.uses !== undefined) assert.equal(job.uses, DEPLOY_CALL, `${name}: ${id}`);
      for (const step of job.steps ?? []) {
        assert.doesNotMatch(`${step.run ?? ''} ${step.uses ?? ''}`, /\bwrangler\b|wrangler-action|pages-action|\bpages\s+(deploy|publish)\b/, `${name}: ${id} does not deploy by itself`);
      }
    }
  }
});

test('nothing prints the environment or turns on tracing or debug output', () => {
  for (const { workflow } of workflows) assertQuiet(workflow);
});

test('every script the workflows run exists', () => {
  for (const { workflow } of workflows) assertScriptsExist(workflow);
});

test('actionlint finds nothing, when it is installed', (t) => {
  assertActionlint(t, NAMES);
});
