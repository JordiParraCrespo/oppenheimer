#!/usr/bin/env node
/**
 * Says what the scheduled CI run on main found, where someone will see it: a
 * red run opens the `main-red` issue (or comments on the open one) with the
 * failed rows of its parts' reports, and a green run closes it. Green is every
 * part passed and every Docker image built.
 *
 *   PIPELINE=<result> IMAGES=<result> PARTS=a,b node scripts/ci/report-main.mjs
 *
 * PIPELINE and IMAGES are what GitHub says became of the parts and of the image
 * builds: `success`, `failure`, `cancelled` or `skipped`.
 *
 * The run is split into PARTS, each on its own VM, and each leaves its report
 * in `.ci-local/parts/ci-report-<part>/report.md`. A part without one ended
 * before it could report itself: nearly always a lost runner.
 *
 * Reads GITHUB_TOKEN (issues: write), GITHUB_API_URL, GITHUB_REPOSITORY,
 * GITHUB_SHA and RUN_URL from the workflow. A red outcome is not an exit code
 * here: the job that failed already failed the run, and this is only the report.
 */
import { existsSync, readFileSync } from 'node:fs';

const LABEL = 'main-red';
const { GITHUB_TOKEN, GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_SHA, RUN_URL } = process.env;
const { PIPELINE, IMAGES, PARTS } = process.env;
const api = `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}`;
const headers = {
  authorization: `Bearer ${GITHUB_TOKEN}`,
  accept: 'application/vnd.github+json',
};

async function call(path, init = {}) {
  const res = await fetch(`${api}${path}`, { ...init, headers });
  if (res.status === 404 && init.allow404) return null;
  if (!res.ok)
    throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

const post = (path, body) => call(path, { method: 'POST', body: JSON.stringify(body) });

/** Every open `main-red` issue, oldest first; there should be one at most. */
async function openIssues() {
  const items = await call(
    `/issues?state=open&labels=${LABEL}&sort=created&direction=asc&per_page=100`,
  );
  return items.filter((item) => !item.pull_request);
}

/** Each part's report, or null for a part that left none. */
const reports = PARTS.split(',').map((part) => {
  const path = `.ci-local/parts/ci-report-${part}/report.md`;
  return { part, text: existsSync(path) ? readFileSync(path, 'utf8') : null };
});

/** What the run found, as the issue says it. */
function findings() {
  if (PIPELINE === 'success') {
    return (
      `Every part of \`pnpm ci:local --all\` passed; the Docker images did not all build (${IMAGES}). ` +
      'The run\'s "Build Docker Images" jobs name the one that failed. ' +
      `Reproduce with \`docker build -f apps/<app>/Dockerfile .\` on \`${sha}\`.`
    );
  }
  const lines = reports.flatMap(({ text }) => text?.split('\n') ?? []);
  const failed = lines.filter((line) => line.startsWith('|') && line.includes('❌'));
  const silent = reports.filter(({ text }) => text === null).map(({ part }) => `\`${part}\``);
  const found = [];
  if (failed.length) {
    found.push(
      ['| Job | Step | Result | Time |', '| --- | --- | --- | --- |', ...failed].join('\n'),
      `Reproduce with \`pnpm ci:local --all\` on \`${sha}\`: it is the program this run ran.`,
    );
  }
  if (silent.length) {
    found.push(
      `These parts ended before they could say what they found, which is what a lost runner looks like: ${silent.join(', ')}. ` +
        'If the log names no failed step, nothing is known about them on this commit: run the workflow again.',
    );
  }
  return found.length ? found.join('\n\n') : 'No step failed; see the log.';
}

const sha = GITHUB_SHA.slice(0, 12);
const issues = await openIssues();

if (PIPELINE === 'success' && IMAGES === 'success') {
  for (const issue of issues) {
    await post(`/issues/${issue.number}/comments`, {
      body: `Green again at \`${sha}\`: ${RUN_URL}`,
    });
    await call(`/issues/${issue.number}`, {
      method: 'PATCH',
      body: JSON.stringify({ state: 'closed', state_reason: 'completed' }),
    });
  }
  console.log(
    issues.length ? `closed ${issues.map((i) => `#${i.number}`).join(', ')}` : 'main is green',
  );
} else {
  const body = [`CI failed on \`main\` at \`${sha}\`: ${RUN_URL}`, '', findings()].join('\n');
  const [issue] = issues;
  if (issue) {
    await post(`/issues/${issue.number}/comments`, { body });
    console.log(`commented on #${issue.number}`);
  } else {
    // Creating an issue with a label that does not exist fails; make it once.
    if (!(await call(`/labels/${LABEL}`, { allow404: true }))) {
      await post('/labels', {
        name: LABEL,
        color: 'b60205',
        description: 'The scheduled CI run on main is red',
      });
    }
    const created = await post('/issues', { title: 'main is red', labels: [LABEL], body });
    console.log(`opened #${created.number}`);
  }
}
