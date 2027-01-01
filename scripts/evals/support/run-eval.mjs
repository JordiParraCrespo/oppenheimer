import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { evalRepository } from './repository.mjs';

/** For the test of an eval: runs the one in `folder` of an `evalRepository`, and reads its report. */
export function runEval({ root, env }, folder, ...args) {
  const command = ['--no-warnings', join(root, folder, 'run.mjs'), ...args];
  const { status, stdout, stderr } = spawnSync(process.execPath, command, {
    encoding: 'utf8',
    env,
  });
  const [, path] = /^Report: (.+)$/m.exec(stdout) ?? [];
  return { status, stdout, stderr, path, report: path && JSON.parse(readFileSync(path, 'utf8')) };
}

/** `--grade` of the eval in `folder` on a report that has `turns` as the runs of `caseId`. */
export function gradeTurns(t, folder, caseId, turns, { commands = {}, args = [] } = {}) {
  const repository = evalRepository(t, { paths: [folder], commands });
  const results = turns.map((turn, index) => ({
    caseId,
    index,
    turn,
    checks: [{ name: 'turn', why: 'it had none' }],
  }));
  const report = { mode: 'agent', ref: 'HEAD', model: 'a-model', runs: turns.length, results };
  repository.write('saved.json', JSON.stringify(report));
  repository.commit();
  const ran = runEval(repository, folder, '--grade', join(repository.root, 'saved.json'), ...args);
  assert.ok(ran.report, ran.stderr);
  return ran;
}

/** The checks of each run that are not right, by name. */
export const missedIn = ({ report }) =>
  report.results.map(({ checks }) =>
    Object.fromEntries(checks.filter((c) => c.answer !== 'right').map((c) => [c.name, c])),
  );

/** An agent that used `tools`, each a name and what it was given. */
export const agentThatUsed = (...tools) => ({
  used: tools.map(([name, input]) => ({ name, input })),
  seconds: 1,
});

/**
 * A `claude` whose answer to a review is what it was asked and what is in its checkout. The first
 * commit its prompt names is the base, and `version` a file that the repository may have. With
 * `MEET`, a folder, it waits there for another reviewer, and says whether one came.
 */
export const LOOKING_REVIEWER = `
node -e '
const { execFileSync } = require("node:child_process");
const { existsSync, readdirSync, readFileSync, writeFileSync } = require("node:fs");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const args = process.argv.slice(1);
const prompt = args[1];
const [base, head] = prompt.match(/[0-9a-f]{40}/g);
const { MEET, OPPENHEIMER_SCREENSHOT_GUARD, OPPENHEIMER_VERIFY_GUARD } = process.env;
const started = Date.now();
if (MEET) writeFileSync(MEET + "/" + process.pid, "");
const hasMet = () => Boolean(MEET) && readdirSync(MEET).length > 1;
const timer = setInterval(() => {
  if (MEET && !hasMet() && Date.now() - started < 30_000) return;
  clearInterval(timer);
  const result = JSON.stringify({
    at: process.cwd(), args, prompt, head, started, ended: Date.now(), hasMet: hasMet(),
    guards: [OPPENHEIMER_SCREENSHOT_GUARD, OPPENHEIMER_VERIFY_GUARD],
    before: git("log", "-1", "--format=%s", base),
    commits: git("log", "--format=%s", base + "..HEAD"),
    isHead: git("rev-parse", "HEAD") === head,
    files: git("diff", "--name-only", base, "HEAD").split("\\n"),
    hasEvals: existsSync("scripts/evals"),
    version: existsSync("version") && readFileSync("version", "utf8"),
  });
  console.log(JSON.stringify({ type: "result", total_cost_usd: 0.5, num_turns: 1, result }));
}, 50);
' -- "$@"`;

/** What each run's `LOOKING_REVIEWER` said. */
export const seenIn = ({ report }) =>
  report.results.map(({ caseId, turn }) => ({ caseId, ...JSON.parse(turn.agent.result) }));

/** Turns whose reviewer ended with each of `reviews`. */
export const turnsThatSay = (...reviews) =>
  reviews.map((review) => ({
    agent: { seconds: 1, costUsd: 0.5, result: `\`\`\`json\n${JSON.stringify(review)}\n\`\`\`` },
  }));
