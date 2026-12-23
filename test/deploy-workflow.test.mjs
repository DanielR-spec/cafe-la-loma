import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workflow = await readFile(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');

test('uploads and deploys an artifact unique to each run attempt', () => {
  const name = 'github-pages-${{ github.run_attempt }}';
  assert.ok(workflow.includes(`name: ${name}`));
  assert.equal(workflow.split(`artifact_name: ${name}`).length - 1, 3);
});

test('retries failed deployments and exposes the successful URL', () => {
  assert.match(workflow, /if: steps\.deployment\.outcome == 'failure'[\s\S]*id: deployment_retry/);
  assert.match(workflow, /if: steps\.deployment_retry\.outcome == 'failure'[\s\S]*id: deployment_final/);
  assert.match(workflow, /url: \$\{\{ steps\.deployment\.outputs\.page_url \|\| steps\.deployment_retry\.outputs\.page_url \|\| steps\.deployment_final\.outputs\.page_url \}\}/);
  assert.equal((workflow.match(/continue-on-error: true/g) || []).length, 2);
});
