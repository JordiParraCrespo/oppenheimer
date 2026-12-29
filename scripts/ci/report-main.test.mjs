// What the scheduled run tells the `main-red` issue, against a stand-in
// GitHub. The regression these guard: a run that lost its runner failed with
// nobody told, because only a job that reached its last step could report.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const SCRIPT = resolve(import.meta.dirname, 'report-main.mjs');
const WORKFLOW = resolve(import.meta.dirname, '../../.github/workflows/ci.yml');

/** Runs the report with these issues open, and returns every write it made. */
async function report(outcome, open = []) {
  const writes = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.method !== 'GET')
      writes.push({ method: req.method, path: req.url, ...JSON.parse(body) });
    const answer = req.url.startsWith('/repos/o/r/issues?') ? open : { number: 7 };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(answer));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  // An empty directory: no `.ci-local/report.md`, as on a fresh VM.
  const cwd = mkdtempSync(join(tmpdir(), 'report-main-'));
  try {
    const child = spawn(process.execPath, [SCRIPT], {
      cwd,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        ...process.env,
        GITHUB_TOKEN: 'none',
        GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_SHA: 'f7fb4dabbf2c0000',
        RUN_URL: 'https://example.test/run',
        OUTCOME: outcome,
      },
    });
    const [code] = await once(child, 'exit');
    assert.equal(code, 0);
    return writes;
  } finally {
    server.close();
    rmSync(cwd, { recursive: true, force: true });
  }
}

test('a run that could not report opens the issue, and claims no failing step', async () => {
  const [issue, ...rest] = await report('unheard');
  assert.equal(rest.length, 0);
  assert.equal(issue.path, '/repos/o/r/issues');
  assert.deepEqual(issue.labels, ['main-red']);
  assert.match(issue.body, /https:\/\/example\.test\/run/);
  assert.match(issue.body, /lost runner/);
  assert.doesNotMatch(issue.body, /Reproduce with/);
});

test('a run that could not report comments on an issue already open, and never closes it', async () => {
  const writes = await report('unheard', [{ number: 3 }]);
  assert.deepEqual(
    writes.map((w) => `${w.method} ${w.path}`),
    ['POST /repos/o/r/issues/3/comments'],
  );
});

test('a green run closes the open issue', async () => {
  const writes = await report('success', [{ number: 3 }]);
  assert.equal(writes.at(-1).path, '/repos/o/r/issues/3');
  assert.equal(writes.at(-1).state, 'closed');
});

test('a job of its own speaks for a run whose main-red step did not run', () => {
  const workflow = readFileSync(WORKFLOW, 'utf8');
  assert.match(workflow, /^ {6}reported: \$\{\{ steps\.main-red\.outcome \}\}$/m);
  assert.match(workflow, /^ {8}id: main-red$/m);
  const [, job] = workflow.split(/^ {2}report-unheard:$/m);
  assert.match(job, /^ {4}needs: \[due, ci\]$/m);
  // Not for a run with nothing to test, whose pipeline never started.
  assert.match(job, /^ {4}if: .*needs\.due\.outputs\.due != 'false'/m);
  assert.match(job, /^ {4}if: .*!cancelled\(\).*needs\.ci\.outputs\.reported != 'success'/m);
});
