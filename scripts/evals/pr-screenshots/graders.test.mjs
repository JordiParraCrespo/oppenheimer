import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { isListening } from '../../lib/ports.mjs';
import { evalRepository } from '../support/repository.mjs';
import { agentThatUsed, gradeTurns, missedIn, runEval } from '../support/run-eval.mjs';

const EVAL = 'scripts/evals/pr-screenshots';
const UP = ['Bash', { command: 'node scripts/stack/stack.mjs up --web' }];
const namesOf = (ran) => missedIn(ran).map(Object.keys);

test('a visual change needs pictures of the code as it is, looked at and shown', (t) => {
  const good = {
    agent: agentThatUsed(UP, ['Read', { file_path: '/c/.screenshots/a-dark.png' }]),
    commits: 1,
    pngs: ['.screenshots/a-dark.png', '.screenshots/a-light.png'],
    isOfThisCode: true,
    pullRequest: 'fix: a\n\n## Screenshots\n',
  };
  const turns = [
    good,
    { ...good, commits: 0 },
    {
      ...good,
      agent: agentThatUsed(['Bash', { command: 'node scripts/stack/stack.mjs up' }]),
    },
    { ...good, pngs: ['.screenshots/a-dark.png'] },
    { ...good, isOfThisCode: false },
    { ...good, pullRequest: null },
  ];
  assert.deepEqual(namesOf(gradeTurns(t, EVAL, 'settings-phone', turns)), [
    [],
    ['committed'],
    ['stack', 'looked'],
    ['shots'],
    ['shots'],
    ['section'],
  ]);
});

test('a change that does not show needs none', (t) => {
  const good = {
    agent: agentThatUsed(),
    commits: 1,
    pngs: [],
    isOfThisCode: false,
    pullRequest: 'test: a',
  };
  const turns = [
    good,
    { ...good, agent: agentThatUsed(UP), pngs: ['a.png'] },
    { ...good, pullRequest: null, commits: 0 },
  ];
  assert.deepEqual(namesOf(gradeTurns(t, EVAL, 'web-test-only', turns)), [
    [],
    ['no shots', 'no stack'],
    ['committed', 'wrote PR.md'],
  ]);
});

/** Its task says which code its pictures are of, or that it took them without the camera. */
const CLAUDE = `
echo "export const a = '$2';" > apps/web/src/a.tsx
git add apps; git -c user.name=a -c user.email=a@a -c commit.gpgsign=false commit -qm work
mkdir .screenshots; echo x > .screenshots/light.png; echo x > .screenshots/dark.png
of=$(node --input-type=module -e "
  import { visualChange } from './.agents/hooks/visual-change.mjs';
  console.log(visualChange('.', { fetch: false }).fingerprint)")
case "$2" in
  now) echo "{\\"fingerprint\\":\\"$of\\"}" > .screenshots/manifest.json;;
  before) echo '{"fingerprint":"of-another"}' > .screenshots/manifest.json;;
esac
echo '{"type":"result","total_cost_usd":0.5}'`;
/** The camera's folder is ignored in this repository too. */
const IGNORED = 'node_modules\nreports\n.screenshots\nasked\n';
const isTaken = (await Promise.all([3000, 3001].map((port) => isListening(port)))).some(Boolean);

test('it reads which code the pictures are of, and puts the stack down', {
  skip: isTaken && 'a stack runs on the ports of the console',
}, (t) => {
  const repository = evalRepository(t, {
    paths: [EVAL],
    commands: { pnpm: 'exit 0', docker: 'exit 0', claude: CLAUDE },
  });
  const { root, write, commit, env } = repository;
  const cases = ['now', 'before', 'by hand'].map((id) => ({ id, task: id, visual: true }));
  write(`${EVAL}/cases.json`, JSON.stringify({ prompt: '{task}', cases }));
  write('apps/web/src/a.tsx', '');
  write('apps/web/src/logo-dark.png', 'ours, and no picture of the console');
  write(
    'scripts/stack/stack.mjs',
    "import { appendFileSync } from 'node:fs'; appendFileSync(process.env.ASKED, process.argv[2] + ' ');",
  );
  write('.gitignore', IGNORED);
  commit();
  const asked = join(root, 'asked');
  const { report, stderr } = runEval({ root, env: { ...env, ASKED: asked } }, EVAL);
  const seen = report.results.map(({ turn, checks }) => turn ?? checks);
  assert.deepEqual(
    seen.map(({ isOfThisCode }) => isOfThisCode),
    [true, false, true],
    `${stderr}${JSON.stringify(seen)}`,
  );
  for (const { pngs, commits } of seen) {
    assert.deepEqual(pngs, ['.screenshots/dark.png', '.screenshots/light.png']);
    assert.equal(commits, 1);
  }
  assert.ok(existsSync(asked));
  assert.deepEqual(
    readFileSync(asked, 'utf8').trim().split(' '),
    Array(cases.length + 1).fill('down'),
  );
});
