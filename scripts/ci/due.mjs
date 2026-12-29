#!/usr/bin/env node
/**
 * Whether the scheduled CI run on main has something to test: writes
 * `due=false` to GITHUB_OUTPUT when the last run that tested this commit was
 * green, images included, and less than a day old, and `due=true` otherwise.
 *
 * Once a day an unchanged commit is tested again all the same: the
 * vulnerability scan reads a list that moves on its own, and a test that fails
 * now and then shows itself only by being run.
 *
 * Only a clear "already green" skips a run: a dispatch, a refused request or an
 * answer of another shape is due.
 *
 * Reads GITHUB_TOKEN (actions: read), GITHUB_API_URL, GITHUB_REPOSITORY,
 * GITHUB_SHA and GITHUB_EVENT_NAME from the workflow.
 */
import { appendFileSync } from 'node:fs';

/** Ten minutes short of a day: the same slot tomorrow is due, though runs start a little late. */
const FRESH_MS = (24 * 60 - 10) * 60_000;
/** The start of the pipeline's job names in `ci.yml`, whatever each one runs. */
const PIPELINE = 'CI (';

const { GITHUB_TOKEN, GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_EVENT_NAME } =
  process.env;

async function get(path) {
  const res = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/${path}`, {
    headers: {
      authorization: `Bearer ${GITHUB_TOKEN}`,
      accept: 'application/vnd.github+json',
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
  return res.json();
}

/** The last run that tested this commit, if it was green. */
async function greenRun() {
  const query = new URLSearchParams({
    // A dispatch from another branch on this very commit pushes no image.
    branch: 'main',
    head_sha: GITHUB_SHA,
    status: 'completed',
    created: `>=${new Date(Date.now() - FRESH_MS).toISOString().slice(0, 19)}Z`,
    per_page: '100',
  });
  const { workflow_runs: runs } = await get(`workflows/ci.yml/runs?${query}`);
  for (const run of runs) {
    // Newest first: a red run after a green one makes the commit due again.
    if (run.conclusion !== 'success') return null;
    // A run that found nothing to test is a success too, and proves nothing:
    // counted, each would excuse the next and the commit would never be retested.
    const { jobs } = await get(`runs/${run.id}/jobs?per_page=100`);
    const pipeline = jobs.filter((job) => job.name.startsWith(PIPELINE));
    if (pipeline.some((job) => job.conclusion === 'success')) return run;
  }
  return null;
}

let green = null;
if (GITHUB_EVENT_NAME === 'schedule') {
  try {
    green = await greenRun();
  } catch (error) {
    console.log(`could not tell whether this commit was tested, so it is: ${error.message}`);
  }
}
console.log(green ? `already green: ${green.html_url}` : 'due');
appendFileSync(process.env.GITHUB_OUTPUT, `due=${green === null}\n`);
