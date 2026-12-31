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
