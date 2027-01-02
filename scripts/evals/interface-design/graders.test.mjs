import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { evalRepository } from '../support/repository.mjs';
import { agentThatUsed, gradeTurns, missedIn, runEval } from '../support/run-eval.mjs';

const EVAL = 'scripts/evals/interface-design';
const CASE = 'host-offline-disabled';
const { cases } = JSON.parse(readFileSync(join(import.meta.dirname, 'cases.json'), 'utf8'));
const { rubric } = cases.find(({ id }) => id === CASE);
const COPY = 'packages/translations/src/en/hosts.json';

const diffOf = (file, line) => `+++ b/${file}\n-<b className="font-bold">\n+${line}`;
const turnOf = (diff = '', ...tools) => ({ agent: agentThatUsed(...tools), commits: 1, diff });
/** A stand-in for the judge that answers with `lines`, among other words. */
const judge = (lines) =>
  `echo '${JSON.stringify({ type: 'result', total_cost_usd: 0.1, result: `Here: ${JSON.stringify(lines)}` })}'`;
const ALL_MET = judge({ lines: rubric.map((_, i) => ({ n: i + 1, met: true })) });

test('a tell counts where it shows, and only in an added line', (t) => {
  const turns = [
    diffOf('apps/web/src/a.tsx', '<b className="font-bold">'),
    diffOf('apps/web/src/__tests__/a.spec.tsx', '<b className="font-bold">'),
    diffOf('apps/web/src/a.tsx', 'const sorry = 1;'),
    diffOf(COPY, '  "a": "Sorry, no hosts",'),
    diffOf(COPY, '  "a": "No hosts",'),
  ].map((diff) => turnOf(diff));
  const ran = gradeTurns(t, EVAL, CASE, turns, { commands: { claude: ALL_MET } });
  assert.deepEqual(
    missedIn(ran).map((missed) => missed['no tells']?.why),
    [
      'heavy-weight in apps/web/src/a.tsx: <b className="font-bold">',
      undefined,
      undefined,
      `apology in ${COPY}: "a": "Sorry, no hosts",`,
      undefined,
    ],
  );
  assert.match(ran.stdout, /3\/5 right, .*, 2 tells, read the rule 0\/5$/m);
});

test('what the judge does not say is open, and no fault of the change', (t) => {
  const skipsTheSecond = judge({
    lines: [
      { n: 1, met: true },
      { n: 3, met: false, why: 'no' },
    ],
  });
  const [read] = missedIn(
    gradeTurns(t, EVAL, CASE, [turnOf()], { commands: { claude: skipsTheSecond } }),
  );
  assert.deepEqual(Object.keys(read), rubric.slice(1));
  assert.equal(read[rubric[1]].answer, 'unsure');
  assert.deepEqual([read[rubric[2]].answer, read[rubric[2]].why], ['wrong', 'no']);

  for (const claude of ['echo no login; exit 1', judge({}), judge('none')]) {
    const [failed] = missedIn(
      gradeTurns(t, EVAL, CASE, [{ ...turnOf(), commits: 0 }], { commands: { claude } }),
    );
    // The commit that is missing is still wrong.
    assert.deepEqual(
      Object.values(failed).map(({ name, answer }) => [name, answer]),
      [
        ['committed', 'wrong'],
        ['judge', 'unsure'],
      ],
    );
  }
});

test('a run whose agent never worked leaves the others their line', (t) => {
  const read = turnOf('', ['Read', { file_path: '/c/.agents/rules/interface-design.md' }]);
  const ran = gradeTurns(t, EVAL, CASE, [read, undefined], { commands: { claude: ALL_MET } });
  assert.match(ran.stdout, /1\/2 right, .*read the rule 1\/2/);
  assert.match(ran.stdout, /it had none/);
});

/** As the agent it keeps the settings and what it was asked in its commit; as the judge, where it is. */
const CLAUDE = `
case "$2" in
  *"You grade a change"*) echo "$PWD $@" > "$SAID"; ${ALL_MET};;
  *) cp .claude/settings.json seen.json; echo "$2" > asked; echo x > pnpm-lock.yaml
     git add .; git -c user.name=a -c user.email=a@a -c commit.gpgsign=false commit -qm work
     echo '{"type":"result","total_cost_usd":0.5}';;
esac`;
const hook = (command) => ({ type: 'command', command });

test('the agent works without the hooks of a session, and the judge reads what it left', (t) => {
  const repository = evalRepository(t, {
    paths: [EVAL],
    commands: { pnpm: 'exit 0', claude: CLAUDE },
  });
  const { root, write, commit, env } = repository;
  const hooks = {
    SessionStart: [{ hooks: [hook('start')] }],
    Stop: [{ hooks: [hook('arch'), hook('cloud-chat.mjs stop')] }, { hooks: [hook('cloud-chat')] }],
    PreToolUse: [{ hooks: [hook('guard')] }],
  };
  write('.claude/settings.json', JSON.stringify({ hooks, model: 'ours' }));
  write('.gitignore', 'node_modules\nreports\n');
  commit();
  const said = join(root, '.git/said');
  const start = (...args) =>
    runEval({ root, env: { ...env, SAID: said } }, EVAL, '--case', CASE, ...args);

  const { status, report, stdout } = start('--judge', 'a-judge', '--read-rule');
  assert.equal(status, 0, stdout);
  const { diff } = report.results[0].turn;
  const added = (file) =>
    [
      ...diff
        .split(`+++ b/${file}\n`)[1]
        .split('\ndiff ')[0]
        .matchAll(/^\+(.*)$/gm),
    ]
      .map(([, line]) => line)
      .join('\n');
  assert.deepEqual(JSON.parse(added('seen.json')), {
    model: 'ours',
    hooks: { Stop: [{ hooks: [hook('arch')] }], PreToolUse: hooks.PreToolUse },
  });
  assert.doesNotMatch(diff, /b\/(\.claude|pnpm-lock)/);
  assert.match(added('asked'), /^Before you start, read \.agents\/rules\/interface-design\.md/);
  assert.equal(report.judge, 'a-judge');
  assert.equal(report.told, 'to read the rule');
  const inTheClone = readFileSync(said, 'utf8');
  assert.match(
    inTheClone,
    /^\S+\/checkout -p [\s\S]*--model a-judge --allowedTools Read,Grep,Glob/,
  );
  assert.match(inTheClone, /your working directory/);

  const plain = start();
  assert.equal(plain.report.told, undefined);
  assert.doesNotMatch(plain.report.results[0].turn.diff, /Before you start/);
  const again = start('--grade', plain.path);
  assert.equal(again.report.judge, plain.report.model);
  assert.match(readFileSync(said, 'utf8'), /Judge only from the diff/);
});
