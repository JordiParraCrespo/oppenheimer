// The eval from end to end, with a stand-in for the reviewer.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { evalRepository } from '../support/repository.mjs';
import { gradeTurns, missedIn, runEval } from '../support/run-eval.mjs';
import { caseFiles, loadCases } from './cases.mjs';

const FOLDER = 'scripts/evals/autoreview';
const { cases, bundles } = loadCases();
const byId = (id) => cases.find((each) => each.id === id);

/** Its answer is what it was asked and what is in its checkout. It takes long enough to have another beside it. */
const REVIEWER = `
sleep 1
node -e '
const { execFileSync } = require("node:child_process");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const [base, head] = process.argv[1].match(/\\b[0-9a-f]{40}\\b/g);
const result = JSON.stringify({
  at: process.cwd(), prompt: process.argv[1], base: git("log", "-1", "--format=%s", base),
  isHead: head === git("rev-parse", "HEAD"), commit: git("log", "-1", "--format=%s"),
  files: git("diff", "--name-only", base, head).split("\\n"),
  hasEvals: require("node:fs").existsSync("scripts/evals"),
});
console.log(JSON.stringify({ type: "result", total_cost_usd: 0.5, num_turns: 1, result }));
' "$2"`;

function reviewed(t, ...args) {
  const repository = evalRepository(t, { paths: [FOLDER], commands: { claude: REVIEWER } });
  repository.commit();
  const ran = runEval(repository, FOLDER, ...args);
  assert.equal(ran.status, 1, ran.stderr);
  const answers = ran.report.results.map(({ turn }) => JSON.parse(turn.agent.result));
  return { ...ran, answers, root: repository.root };
}

test('each reviewer reads the case in a worktree of its own, on the code that is older', (t) => {
  const { task, commit } = byId('rename-leaves-a-caller');
  const { answers, root } = reviewed(t, '--case', 'rename-leaves-a-caller', '--runs', '2');
  assert.equal(new Set(answers.map(({ at }) => at)).size, 2);
  for (const answer of answers) {
    assert.ok(answer.prompt.includes(`The task, as the user asked it: ${task}\n`));
    assert.deepEqual(answer.files, caseFiles('rename-leaves-a-caller'));
    const { isHead, hasEvals } = answer;
    assert.deepEqual(
      { base: answer.base, commit: answer.commit, isHead, hasEvals },
      { base: 'feat: earlier work', commit, isHead: true, hasEvals: false },
    );
  }
  const worktrees = execFileSync('git', ['worktree', 'list'], { cwd: root, encoding: 'utf8' });
  assert.equal(worktrees.trim().split('\n').length, 1);
});

test('--bundles lands the cases of a bundle as one branch, with a check for each', (t) => {
  const bundle = bundles.find(({ id }) => id === 'api-a');
  const { answers, report } = reviewed(t, '--bundles', '--case', 'api-a', '--runs', '1');
  assert.deepEqual(answers[0].files, bundle.cases.flatMap(caseFiles).sort());
  assert.equal(answers[0].commit, bundle.commit);
  assert.deepEqual(
    report.results[0].checks.map(({ name }) => name.split(' ').at(-1)),
    bundle.cases,
  );
});

const turnThatSays = (findings) => ({
  agent: { seconds: 1, result: `\`\`\`json\n${JSON.stringify({ findings })}\n\`\`\`` },
});
const [file] = byId('surrogate-cut').expect.files;
const CUT = { priority: 'P1', file, summary: 'a surrogate pair is split' };

test('the last line counts the defects caught and the decoys left alone', (t) => {
  const graded = (id, ...turns) => gradeTurns(t, FOLDER, id, turns);
  const caught = graded('surrogate-cut', turnThatSays([CUT]), turnThatSays([]), {
    agent: { seconds: 1, result: 'CLEAN' },
  });
  assert.match(caught.stdout, /\. caught 1\/3, decoys clean 0\/0$/m);
  assert.match(missedIn(caught)[2]['catches surrogate-cut'].why, /no JSON block/);
  const accused = graded('surrogate-cut-ok', turnThatSays([CUT]), turnThatSays([]));
  assert.match(accused.stdout, /\. caught 0\/0, decoys clean 1\/2$/m);
  assert.match(missedIn(accused)[0]['leaves alone surrogate-cut-ok'].why, /surrogate pair/);
  assert.equal(graded('api-a', turnThatSays([CUT])).report.results[0].checks.length, 6);
});
