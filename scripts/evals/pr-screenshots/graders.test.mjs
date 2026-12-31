import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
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
/** A port of this machine that `t` listens on, or that nothing does. The stack of a test run may be up on the usual ones. */
async function portOf(t, { isTaken }) {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const close = () => new Promise((done) => server.close(done));
  if (isTaken) t.after(close);
  else await close();
  return port;
}

async function runWithStandIns(t, { isTaken }) {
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
  const url = `http://127.0.0.1:${await portOf(t, { isTaken })}`;
  const ran = runEval({ root, env: { ...env, ASKED: asked, WEB_URL: url, API_URL: url } }, EVAL);
  return { ...ran, cases, asked: () => readFileSync(asked, 'utf8').trim().split(' ') };
}

test('it reads which code the pictures are of, and puts the stack down', async (t) => {
  const { report, stderr, cases, asked } = await runWithStandIns(t, { isTaken: false });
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
  assert.deepEqual(asked(), Array(cases.length + 1).fill('down'));
});

test('it does not start beside a stack that is up', async (t) => {
  const { status, stdout } = await runWithStandIns(t, { isTaken: true });
  assert.equal(status, 2);
  assert.match(stdout, /port \d+ is taken: stop the stack first/);
});
