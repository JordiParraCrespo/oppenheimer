// Which scheduled runs are skipped, against a stand-in GitHub. The regression
// these guard: a skipped run is itself a success, so counting it would excuse
// every later run and a commit would never be tested again.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const SCRIPT = resolve(import.meta.dirname, 'due.mjs');
const WORKFLOW = resolve(import.meta.dirname, '../../.github/workflows/ci.yml');
const CI = 'CI (pnpm ci:local --all)';

/**
 * What the script writes when GitHub knows these runs, newest first: each a
 * list of its jobs, and red when one of them is.
 */
async function due(runs, { event = 'schedule', status = 200 } = {}) {
  const asked = [];
  const server = createServer((req, res) => {
    asked.push(new URL(req.url, 'http://github.test'));
    const job = req.url.match(/\/runs\/(\d+)\/jobs/);
    res.statusCode = status;
    res.end(
      JSON.stringify(
        job
          ? { jobs: runs[job[1]].map(([name, conclusion]) => ({ name, conclusion })) }
          : {
              workflow_runs: runs.map((jobs, id) => ({
                id,
                html_url: `run ${id}`,
                conclusion: jobs.some(([, result]) => result === 'failure') ? 'failure' : 'success',
              })),
            },
      ),
    );
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const dir = mkdtempSync(join(tmpdir(), 'due-'));
  try {
    const child = spawn(process.execPath, [SCRIPT], {
      stdio: 'ignore',
      env: {
        ...process.env,
        GITHUB_TOKEN: 'none',
        GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_SHA: 'abc123',
        GITHUB_EVENT_NAME: event,
        GITHUB_OUTPUT: join(dir, 'output'),
      },
    });
    const [code] = await once(child, 'exit');
    assert.equal(code, 0);
    return { output: readFileSync(join(dir, 'output'), 'utf8').trim(), asked };
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a commit whose pipeline was green within the day is not tested again', async () => {
  const { output, asked } = await due([[[CI, 'success']]]);
  assert.equal(output, 'due=false');
  const query = asked[0].searchParams;
  assert.equal(query.get('head_sha'), 'abc123');
  assert.equal(query.get('status'), 'completed');
  const age = Date.now() - Date.parse(query.get('created').slice(2));
  assert.ok(age > 23 * 3_600_000 && age < 24 * 3_600_000, query.get('created'));
});

test('a run that skipped the pipeline does not count as having tested the commit', async () => {
  assert.equal((await due([[[CI, 'skipped']], [[CI, 'skipped']]])).output, 'due=true');
  assert.equal((await due([[[CI, 'skipped']], [[CI, 'success']]])).output, 'due=false');
});

test('a commit that went red after it was green is due', async () => {
  assert.equal((await due([[[CI, 'failure']], [[CI, 'success']]])).output, 'due=true');
  assert.equal(
    (
      await due([
        [
          [CI, 'success'],
          ['Build Docker Images (api)', 'failure'],
        ],
      ])
    ).output,
    'due=true',
  );
  assert.equal((await due([[[CI, 'success']], [[CI, 'failure']]])).output, 'due=false');
});

test('a new commit, a dispatch and an answer nobody can read are all due', async () => {
  assert.equal((await due([])).output, 'due=true');
  assert.equal((await due([[[CI, 'success']]], { event: 'workflow_dispatch' })).output, 'due=true');
  assert.equal((await due([[[CI, 'success']]], { status: 403 })).output, 'due=true');
});

test('the workflow names its pipeline as the script looks for it, and only a "false" skips it', () => {
  const workflow = readFileSync(WORKFLOW, 'utf8');
  const [, job] = workflow.split(/^ {2}ci:$/m);
  assert.match(job, /^ {4}name: CI \(/m);
  assert.match(job, /^ {4}if: \$\{\{ !cancelled\(\) && needs\.due\.outputs\.due != 'false' \}\}$/m);
});
