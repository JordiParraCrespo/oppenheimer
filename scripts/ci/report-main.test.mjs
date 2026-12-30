// What the scheduled run tells the `main-red` issue, against a stand-in
// GitHub. The regression these guard: a run that lost its runner failed with
// nobody told, because only a job that reached its last step could report; and
// a part of the split run that says nothing reads as one that found nothing;
// and a run whose image did not build was called green, which closed the issue.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { SKIPPABLE } from './plan.mjs';

const SCRIPT = resolve(import.meta.dirname, 'report-main.mjs');
const WORKFLOW = resolve(import.meta.dirname, '../../.github/workflows/ci.yml');

/**
 * Runs the report with these issues open and these parts' reports downloaded,
 * and returns every write it made. GitHub skips the images of a pipeline that
 * did not pass.
 */
async function report(
  pipeline,
  { open = [], parts = {}, images = pipeline === 'success' ? 'success' : 'skipped' } = {},
) {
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
  const cwd = mkdtempSync(join(tmpdir(), 'report-main-'));
  for (const [part, text] of Object.entries(parts)) {
    const dir = join(cwd, '.ci-local/parts', `ci-report-${part}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'report.md'), text);
  }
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
        PIPELINE: pipeline,
        IMAGES: images,
        PARTS: 'checks,go,unit,suites',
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
  const [issue, ...rest] = await report('failure');
  assert.equal(rest.length, 0);
  assert.equal(issue.path, '/repos/o/r/issues');
  assert.deepEqual(issue.labels, ['main-red']);
  assert.match(issue.body, /https:\/\/example\.test\/run/);
  assert.match(issue.body, /lost runner/);
  assert.doesNotMatch(issue.body, /Reproduce with/);
});

test('a run that could not report comments on an issue already open, and never closes it', async () => {
  const writes = await report('failure', { open: [{ number: 3 }] });
  assert.deepEqual(
    writes.map((w) => `${w.method} ${w.path}`),
    ['POST /repos/o/r/issues/3/comments'],
  );
});

test('a green run closes the open issue', async () => {
  const writes = await report('success', { open: [{ number: 3 }] });
  assert.equal(writes.at(-1).path, '/repos/o/r/issues/3');
  assert.equal(writes.at(-1).state, 'closed');
});

test('an image that did not build is a red main: it opens the issue and never closes one', async () => {
  for (const images of ['failure', 'cancelled', 'skipped']) {
    const [issue, ...rest] = await report('success', { images });
    assert.equal(rest.length, 0);
    assert.deepEqual(issue.labels, ['main-red']);
    assert.match(issue.body, /Docker images did not all build/);
    assert.doesNotMatch(issue.body, /lost runner/);

    const writes = await report('success', { images, open: [{ number: 3 }] });
    assert.deepEqual(
      writes.map((w) => `${w.method} ${w.path}`),
      ['POST /repos/o/r/issues/3/comments'],
    );
  }
});

const GREEN =
  '| Job | Step | Result | Time |\n| --- | --- | --- | --- |\n| lint | Biome | ✅ passed | 9s |\n';
const RED =
  '| Job | Step | Result | Time |\n| --- | --- | --- | --- |\n| test | turbo test | ❌ failed | 9s |\n';

test('the issue names the failed step of whichever part had it, and the part that said nothing', async () => {
  const [issue] = await report('failure', { parts: { checks: GREEN, go: GREEN, unit: RED } });
  assert.match(issue.body, /\| test \| turbo test \| ❌ failed/);
  assert.doesNotMatch(issue.body, /Biome/);
  assert.match(issue.body, /lost runner looks like: `suites`\./);
});

test('a failure every part reported claims no lost runner', async () => {
  const [issue] = await report('failure', {
    parts: { checks: GREEN, go: GREEN, unit: RED, suites: GREEN },
  });
  assert.match(issue.body, /Reproduce with/);
  assert.doesNotMatch(issue.body, /lost runner/);
});

const workflow = readFileSync(WORKFLOW, 'utf8');
const parts = [...workflow.matchAll(/^ {10}- part: (\S+)\n {12}skip: (\S+)$/gm)].map(
  ([, part, skip]) => ({ part, skip: skip.split(',') }),
);

// The records that a push waits for stay on the machine they were made on, so GitHub never asks for them.
const RUN_ON_GITHUB = SKIPPABLE.filter((job) => job !== 'push-ready');

test('every job of the pipeline runs in exactly one part of the scheduled run', () => {
  assert.equal(parts.length, 4);
  for (const job of RUN_ON_GITHUB) {
    const running = parts.filter(({ skip }) => !skip.includes(job)).map(({ part }) => part);
    assert.equal(running.length, 1, `${job} runs in ${running.join(', ') || 'no part'}`);
  }
});

test('a job of its own speaks for every part and image, whatever became of them', () => {
  const [, job] = workflow.split(/^ {2}report:$/m);
  assert.match(job, /^ {4}needs: \[due, ci, build-images\]$/m);
  assert.match(job, /^ {10}PIPELINE: \$\{\{ needs\.ci\.result \}\}$/m);
  assert.match(job, /^ {10}IMAGES: \$\{\{ needs\.build-images\.result \}\}$/m);
  // Not for a run with nothing to test, whose pipeline never started.
  assert.match(job, /^ {4}if: .*needs\.due\.outputs\.due != 'false'/m);
  assert.match(job, /^ {4}if: .*!cancelled\(\).*github\.ref == 'refs\/heads\/main' \}\}$/m);
  assert.match(job, new RegExp(`^ {10}PARTS: ${parts.map(({ part }) => part).join(',')}$`, 'm'));
});
