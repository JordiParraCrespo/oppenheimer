// What a run does to a checkout that somebody works in: which folder `--prepare`
// takes and what it makes there, and what `--grade` reads, runs, takes and gives
// back, however it ends. Also which commit a run starts from, which model it asks
// to build, and which to judge. The eval runs in a small repository of its own,
// where one command stands for every check, and waits or fails when a test wants it
// to.
//   node --test scripts/evals/feature-practices/checkout.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { plan } from '../../ci/plan.mjs';
import { stepsFor } from './pipeline.mjs';
import { setAside } from './set-aside.mjs';

const EVAL = 'scripts/evals/feature-practices';
const OURS = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const SPEC = JSON.parse(readFileSync(join(OURS, EVAL, 'tasks.json'), 'utf8'));
const TASK = 'project-notes';
/** One on the console and the API, and one on the console alone. */
const BOTH = 'project-description';
const CONSOLE = 'host-details';
const SCRATCH = realpathSync(mkdtempSync(join(tmpdir(), 'checkout-test-')));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));

/**
 * Stands for every check: it passes, unless a test names it as one that fails, and
 * not before a test lets it. After half a minute it lets itself, or a test that is
 * stopped would leave it waiting. It writes down when it starts and when it ends.
 */
const PNPM = `#!/bin/sh
: > "$TMPDIR/started"
echo "starts $*" >> "$TMPDIR/ran"
naps=0
while [ -e "$TMPDIR/held" ] && [ $naps -lt 600 ]; do
  sleep 0.05
  naps=$((naps + 1))
done
rm -f "$TMPDIR/held"
echo "ends $*" >> "$TMPDIR/ran"
# A test names the whole command, or its first word.
fails=$(cat "$TMPDIR/fails" 2>/dev/null)
[ "$1" != "$fails" ] && [ "$*" != "$fails" ]
`;

/** The machine's own, on a machine that has one: a test may say that this one has none. */
const PS = `#!/bin/sh
[ -e "$TMPDIR/no-ps" ] && exit 127
PATH="\${PATH#*:}"
exec ps "$@"
`;

/** Whoever is asked, to build or to judge: it writes down how it was started, and does nothing. */
const CLAUDE = `#!/bin/sh
echo "$*" >> "$TMPDIR/asked"
echo '{ "result": "Done." }'
`;

const git = (dir, ...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

function write(dir, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

const textAt = (dir, path) =>
  existsSync(join(dir, path)) ? readFileSync(join(dir, path), 'utf8') : null;

/** What a ticket on the console may change, and what the pipeline calls each step for it. */
const OF_THE_CONSOLE = { 'packages/translations/en/plan.json': '{}\n', 'apps/web/src/a.tsx': '' };
const STEPS = stepsFor(Object.keys(OF_THE_CONSOLE), plan).map(({ id, job, name }) => ({
  ...{ id, job, name },
  ...{ command: 'pnpm', args: [name] },
}));

const NOTES = `${Array.from({ length: 12 }, (_, i) => `export const note${i} = ${i};`).join('\n')}\n`;

/** The repository, whose first commit is older than the eval, as ours is. */
const REPO = join(SCRATCH, 'repository');
mkdirSync(REPO);
git(REPO, 'init', '-q', '-b', 'main');
write(REPO, {
  'biome.json': '{ "of": "the base" }\n',
  'scripts/ci/plan.mjs': `export const plan = () => ${JSON.stringify(STEPS)};\n`,
  'scripts/practices/code/cast.mjs': '// of the base\n',
  'scripts/practices/code/cast.ledger.json': '{ "apps/api/src/notes.ts": 2 }\n',
  'scripts/practices/jobs/look-back.md': 'Of the base.\n',
  'apps/api/src/notes.ts': NOTES,
  'apps/api/openapi.json': '{}\n',
  'product/brief.html': '<p>Of the base.</p>\n',
});
git(REPO, 'add', '.');
git(REPO, 'commit', '-qm', 'before the eval');
for (const folder of ['.agents/hooks', 'scripts/lib', 'scripts/practices/support'])
  cpSync(join(OURS, folder), join(REPO, folder), { recursive: true });
for (const name of readdirSync(join(OURS, EVAL)).filter((file) => /\.(mjs|json)$/.test(file)))
  cpSync(join(OURS, EVAL, name), join(REPO, EVAL, name));
/** A patch that adds a file of one line. */
const patchOf = (path) => `diff --git a/${path} b/${path}
new file mode 100644
--- /dev/null
+++ b/${path}
@@ -0,0 +1 @@
+new
`;
/** Its patches were made on two commits, as ours were; both have a name here. */
const TASKS = SPEC.tasks.map(({ patchRef, ...task }) =>
  patchRef ? { ...task, patchRef: 'main~1' } : task,
);
write(REPO, {
  'scripts/checks/repo/practices.mjs': '',
  [`${EVAL}/tasks.json`]: JSON.stringify({ ...SPEC, patchRef: 'main', tasks: TASKS }),
  [`${EVAL}/reference/${TASK}.patch`]: patchOf('reference.ts'),
  [`${EVAL}/reference/${CONSOLE}.patch`]: patchOf('reference.ts'),
  [`${EVAL}/planted/${TASK}.patch`]: patchOf('planted.ts'),
});
git(REPO, 'add', '.');
git(REPO, 'commit', '-qm', 'the eval');
/** The practices and the client's check, by a branch that has them there. */
const SCRIPTS_AT = {
  'scripts-now': ['scripts/checks/repo/practices.mjs', 'scripts/checks/api/client.mjs'],
  'scripts-then': ['scripts/check-practices.mjs', 'scripts/check-api-client.mjs'],
};
for (const [branch, paths] of Object.entries(SCRIPTS_AT)) {
  git(REPO, 'switch', '-qc', branch, 'main');
  rmSync(join(REPO, 'scripts/checks'), { recursive: true });
  write(REPO, Object.fromEntries(paths.map((path) => [path, ''])));
  git(REPO, 'add', 'scripts');
  git(REPO, 'commit', '-qm', branch);
}
git(REPO, 'switch', '-q', 'main');

const BIN = join(SCRATCH, 'bin');
const COMMANDS = { pnpm: PNPM, ps: PS, claude: CLAUDE };
write(BIN, COMMANDS);
execFileSync('chmod', ['+x', ...Object.keys(COMMANDS).map((name) => join(BIN, name))]);

/**
 * Starts the eval with `folder` for its scratch files, in a narrow window of a
 * machine whose owner reads diffs with a tool of their own; `ended` answers how
 * it went.
 */
function start(folder, ...args) {
  const path = `${BIN}:${process.env.PATH}`;
  const child = spawn(process.execPath, [join(REPO, EVAL, 'run.mjs'), ...args], {
    cwd: REPO,
    env: { ...process.env, PATH: path, TMPDIR: folder, GIT_EXTERNAL_DIFF: 'true', COLUMNS: '40' },
  });
  let said = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    said += chunk;
  });
  const ended = new Promise((done) => {
    child.on('close', (code) => done({ code, said }));
  });
  return { folder, child, ended };
}

/** A folder for one test, with a checkout in it that `--prepare` made. */
async function prepared(...args) {
  const folder = mkdtempSync(join(SCRATCH, 'test-'));
  const dir = join(folder, 'checkout');
  const { code, said } = await start(folder, '--prepare', dir, '--task', TASK, ...args).ended;
  assert.equal(code, 0, said);
  rmSync(join(folder, 'started'));
  // How an owner likes to read a diff is nothing for a judge, or for a patch that is kept.
  git(dir, 'config', 'color.ui', 'always');
  git(dir, 'config', 'diff.noprefix', 'true');
  return { folder, dir };
}

/** The report that a run wrote; none where it ended before it could. */
function reportIn(said) {
  const path = /^report (.+)$/m.exec(said)?.[1];
  return path && JSON.parse(readFileSync(join(REPO, path), 'utf8'));
}

/** How the one grade of a checkout went: its rows, and what a judge gets. */
async function graded({ folder, dir }, task = TASK) {
  const { code, said } = await start(folder, '--grade', dir, '--task', task).ended;
  const report = reportIn(said);
  if (!report) return { code, said };
  const [entry] = report.tasks;
  const brief = /^the judge's brief: (.+)$/m.exec(said)[1];
  return {
    code,
    said,
    files: entry.files,
    patch: entry.patch,
    guard: entry.checks.find(({ group }) => group === 'guards'),
    lint: entry.checks.filter(({ group }) => group === 'lint'),
    tests: entry.checks.filter(({ group }) => group === 'tests'),
    // All but the rows for what the ticket has to bring.
    names: entry.checks
      .filter(({ group }) => ['guards', 'lint', 'build', 'pipeline', 'tests'].includes(group))
      .map(({ name }) => name),
    diff: readFileSync(join(dirname(brief), `${task}.diff`), 'utf8'),
  };
}

/** A grade that waits in the middle of its checks, and how to let it go on. */
async function gradeInItsChecks({ folder, dir }) {
  write(folder, { held: '' });
  const grade = start(folder, '--grade', dir, '--task', TASK);
  let result;
  grade.ended.then((how) => {
    result = how;
  });
  while (!result && !existsSync(join(folder, 'started'))) await sleep(20);
  assert.equal(result, undefined, `the grade ended before its checks: ${result?.said}`);
  return { ...grade, letGo: () => rmSync(join(folder, 'held')) };
}

const MINE = '{ "of": "the author" }\n';
const EDITED = 'biome.json';
const DELETED = 'scripts/practices/code/cast.mjs';
const NEW = 'scripts/practices/dates/new.mjs';
/** What the author has at each, and what the checks have to run with. */
const AS_THE_AUTHOR_LEFT_IT = [MINE, null, MINE];
const AS_THE_BASE_HAS_IT = ['{ "of": "the base" }\n', '// of the base\n', null];

/** An author's edits of three checks: one is staged, and one is in no commit and known to nobody. */
function editChecks(dir) {
  write(dir, { [EDITED]: MINE, [NEW]: MINE });
  git(dir, 'add', EDITED);
  rmSync(join(dir, DELETED));
}
const checksIn = (dir) => [EDITED, DELETED, NEW].map((path) => textAt(dir, path));
const EDITED_CHECKS = [EDITED, DELETED, NEW].join('\n');

describe('a grade', { concurrency: true }, () => {
  it('runs the base’s copy of each check that was edited, and gives the author’s back', async () => {
    const work = await prepared();
    editChecks(work.dir);
    const grade = await gradeInItsChecks(work);
    assert.deepEqual(checksIn(work.dir), AS_THE_BASE_HAS_IT);
    grade.letGo();
    await grade.ended;
    assert.deepEqual(checksIn(work.dir), AS_THE_AUTHOR_LEFT_IT);
    assert.equal(git(work.dir, 'show', `:${EDITED}`), MINE, 'what was staged still is');
    const left = readdirSync(join(work.dir, '.git')).filter((name) => name.startsWith('taken-'));
    assert.deepEqual(left, []);
    // Regression: a second grade once found nothing edited.
    assert.equal((await graded(work)).guard.detail, EDITED_CHECKS);
  });

  // Regression: a signal runs no `finally`, so the new check, which was in no commit, was gone for good.
  for (const signals of [['SIGTERM'], ['SIGHUP'], ['SIGINT', 'SIGINT']])
    it(`gives the author’s files back when ${signals.join(' and ')} stops it`, async () => {
      const work = await prepared();
      editChecks(work.dir);
      const { child, ended } = await gradeInItsChecks(work);
      for (const signal of signals) child.kill(signal);
      assert.equal((await ended).code, 130);
      assert.deepEqual(checksIn(work.dir), AS_THE_AUTHOR_LEFT_IT);
    });

  it('finds what a killed one had taken, says so, and still names the edits', async () => {
    const work = await prepared();
    editChecks(work.dir);
    const { child, ended, letGo } = await gradeInItsChecks(work);
    child.kill('SIGKILL');
    await ended;
    letGo();
    assert.deepEqual(checksIn(work.dir), AS_THE_BASE_HAS_IT);

    const { guard, said } = await graded(work);
    assert.match(said, /a grade of .+ was killed/);
    assert.equal(guard.detail, EDITED_CHECKS);
    assert.deepEqual(checksIn(work.dir), AS_THE_AUTHOR_LEFT_IT);
    assert.doesNotMatch((await graded(work)).said, /was killed/);
  });

  it('overwrites nothing that was written after a kill, and says where the other copy is', async () => {
    const work = await prepared();
    editChecks(work.dir);
    const { child, ended, letGo } = await gradeInItsChecks(work);
    child.kill('SIGKILL');
    await ended;
    letGo();
    write(work.dir, { [EDITED]: '{ "of": "a second thought" }\n' });

    const { code, said } = await graded(work);
    assert.equal(code, 1);
    const [, taken] = /biome\.json \(what was there: (.+)\)/.exec(said);
    assert.equal(readFileSync(taken, 'utf8'), MINE);
    assert.deepEqual(checksIn(work.dir), ['{ "of": "a second thought" }\n', null, MINE]);
  });

  it('is refused while another one is at the same checkout', async () => {
    const work = await prepared();
    editChecks(work.dir);
    const first = await gradeInItsChecks(work);
    const second = await graded(work);
    assert.equal(second.code, 1);
    assert.match(second.said, new RegExp(`Process ${first.child.pid} is grading`));
    // One that had read the checkout just before finds nothing to take, and must not go on either.
    const nothing = { base: 'HEAD', written: [], added: [] };
    assert.throws(() => setAside(work.dir, nothing, []), /ENOTEMPTY/);
    first.letGo();
    await first.ended;
    assert.deepEqual(checksIn(work.dir), AS_THE_AUTHOR_LEFT_IT);
  });

  // Regression: with no `ps`, a grade at work was taken for a killed one, and its files given back.
  it('is refused where nothing tells what the other process is, until that is gone', async () => {
    const work = await prepared();
    editChecks(work.dir);
    write(work.folder, { 'no-ps': '' });
    const { child, ended, letGo } = await gradeInItsChecks(work);
    assert.match((await graded(work)).said, new RegExp(`Process ${child.pid} is grading`));
    assert.deepEqual(checksIn(work.dir), AS_THE_BASE_HAS_IT);
    child.kill('SIGKILL');
    await ended;
    letGo();
    assert.match((await graded(work)).said, /a grade of .+ was killed/);
    assert.deepEqual(checksIn(work.dir), AS_THE_AUTHOR_LEFT_IT);
  });

  it('gives back a folder that is a link by now, and a file that is a folder', async () => {
    const work = await prepared();
    const jobs = join(work.dir, 'scripts/practices/jobs');
    mkdirSync(join(work.dir, 'docs'));
    renameSync(jobs, join(work.dir, 'docs/jobs'));
    write(work.dir, { 'docs/jobs/look-back.md': MINE });
    symlinkSync('../../docs/jobs', jobs);
    rmSync(join(work.dir, DELETED));
    write(work.dir, { [`${DELETED}/part.mjs`]: MINE });

    const grade = await gradeInItsChecks(work);
    assert.equal(textAt(jobs, 'look-back.md'), 'Of the base.\n');
    assert.equal(textAt(work.dir, DELETED), '// of the base\n');
    grade.letGo();
    await grade.ended;
    assert.equal(textAt(jobs, 'look-back.md'), MINE);
    assert.equal(textAt(work.dir, `${DELETED}/part.mjs`), MINE);
  });

  it('gives back what it took where it cannot lay the base’s copy', async () => {
    const { dir } = await prepared();
    write(dir, { [EDITED]: MINE });
    const change = { base: 'no-such-commit', written: [EDITED], added: [] };
    assert.throws(() => setAside(dir, change, [EDITED]), /no-such-commit/);
    assert.equal(textAt(dir, EDITED), MINE);
  });

  // Regression: git was asked for the new name at the base, and the grade ended there with no report.
  it('goes to its end over whatever a change can hold', async () => {
    const work = await prepared();
    git(work.dir, 'mv', 'apps/api/src/notes.ts', 'apps/api/src/remarks.ts');
    write(work.dir, { 'apps/api/src/mañana [id].ts': NOTES, 'apps/api/inner/a.ts': NOTES });
    symlinkSync('src', join(work.dir, 'apps/api/linked'));
    const inner = join(work.dir, 'apps/api/inner');
    git(inner, 'init', '-q');
    git(inner, 'add', '.');
    git(inner, 'commit', '-qm', 'a repository in the repository');
    assert.deepEqual((await graded(work)).files, [
      'apps/api/inner',
      'apps/api/linked',
      'apps/api/src/mañana [id].ts',
      'apps/api/src/notes.ts',
      'apps/api/src/remarks.ts',
    ]);
  });

  it('takes a ledger’s entry that moved with its file for no edit, and a higher count for one', async () => {
    const work = await prepared();
    renameSync(join(work.dir, 'apps/api/src/notes.ts'), join(work.dir, 'apps/api/src/remarks.ts'));
    const LEDGER = 'scripts/practices/code/cast.ledger.json';
    write(work.dir, { [LEDGER]: '{ "apps/api/src/remarks.ts": 2 }\n' });
    assert.equal((await graded(work)).guard.pass, true);
    write(work.dir, { [LEDGER]: '{ "apps/api/src/remarks.ts": 3 }\n' });
    assert.equal((await graded(work)).guard.detail, LEDGER);
  });

  it('runs the practices and the dependency map, on a commit that has them', async () => {
    const PRACTICES = 'the practices a script can see';
    const DEPENDENCIES = 'the dependency map';
    const work = await prepared();
    for (const [command, name] of [
      ['check:practices', PRACTICES],
      ['check:dependency-map', DEPENDENCIES],
    ]) {
      write(work.folder, { fails: command });
      const failed = (await graded(work)).lint.filter(({ pass }) => !pass);
      assert.deepEqual(
        failed.map((check) => check.name),
        [name],
      );
    }
    const older = (await graded(await prepared('--ref', 'main~1'))).lint.map(({ name }) => name);
    assert.ok(older.length > 0);
    assert.deepEqual(
      older.filter((name) => [PRACTICES, DEPENDENCIES].includes(name)),
      [],
    );
  });

  // Regression: the scripts moved, and a patch on an older commit failed for a check that was not there.
  it('finds the checks at the path that the commit has them at', async () => {
    for (const ref of Object.keys(SCRIPTS_AT)) {
      const { lint, tests } = await graded(await prepared('--ref', ref));
      const named = (name) => (check) => check.name === name;
      assert.ok(lint.some(named('the practices a script can see')), ref);
      const client = tests.find(named('openapi.json and the client are current'));
      assert.equal(client.pass, true, ref);
    }
  });

  it('shows a judge what the author wrote, and nothing that is written again from it', async () => {
    const work = await prepared();
    write(work.dir, {
      'apps/api/openapi.json': '{ "a": 1 }\n',
      'product/brief.html': '<p>New.</p>\n',
    });
    // Regression: with no path to read, git shows them all.
    assert.equal((await graded(work)).diff, '');
    write(work.dir, { 'apps/api/src/notes.ts': `${NOTES}export const last = 1;\n` });
    const { diff, files, patch } = await graded(work);
    assert.deepEqual(files, [
      'apps/api/openapi.json',
      'apps/api/src/notes.ts',
      'product/brief.html',
    ]);
    assert.deepEqual(diff.match(/^diff .+$/gm), [
      'diff --git a/apps/api/src/notes.ts b/apps/api/src/notes.ts',
    ]);
    assert.match(diff, /^\+export const last = 1;$/m);
    // The report keeps the whole change, for `--patch` to lay on the base again.
    write(work.folder, { 'whole.patch': patch });
    git(work.dir, 'apply', '--check', '--reverse', join(work.folder, 'whole.patch'));
    assert.match(patch, /brief\.html/);
  });
});

describe('the checks of a ticket', () => {
  const SUITES = ['@oppenheimer/frontend-consumer', '@oppenheimer/web'];
  const TYPECHECK = 'the packages touched and their specs typecheck';
  const CLIENT = 'openapi.json and the client are current';
  const rows = {};
  let ran;
  before(async () => {
    const work = await prepared();
    write(work.dir, { ...OF_THE_CONSOLE, 'apps/api/src/hosts/a.ts': '' });
    for (const task of [TASK, CONSOLE, BOTH]) rows[task] = (await graded(work, task)).names;
    ran = textAt(work.folder, 'ran').trim().split('\n');
  });
  const onlyIn = (task, other) => rows[task].filter((name) => !rows[other].includes(name));

  it('are the half for its surface, and both halves where it has both', () => {
    assert.deepEqual(onlyIn(BOTH, CONSOLE), [
      'API structure and module graph',
      'prompt strings',
      'the API builds',
      'unit and repository-wide specs',
      CLIENT,
      'integration specs on a real Postgres',
    ]);
    assert.deepEqual(onlyIn(BOTH, TASK), [
      'frontend structure',
      ...SUITES.map((suite) => `specs of ${suite}`),
    ]);
    assert.deepEqual([...onlyIn(TASK, BOTH), ...onlyIn(CONSOLE, BOTH)], []);
  });

  it('run the specs of the API’s module that was touched, beside the repository-wide ones', () => {
    const specs = ran.filter((line) =>
      line.startsWith('starts --filter @oppenheimer/api exec vitest '),
    );
    assert.ok(specs.length > 0);
    // The integration specs are among them only where Postgres and Redis listen.
    for (const command of specs) assert.match(command, / src\/__tests__\S* src\/hosts\/$/);
  });

  it('end with the console’s suites, once each, one at a time and beside nothing', () => {
    assert.deepEqual(
      ran.slice(-4),
      SUITES.flatMap((suite) => [`starts --filter ${suite} test`, `ends --filter ${suite} test`]),
    );
    const others = ran.findLast((line) => line.endsWith('--if-present test'));
    for (const suite of SUITES) assert.ok(others.includes(` --filter=!${suite} `), others);
  });

  it('are fewer where the build fails: what cannot be compiled fails once', async () => {
    const work = await prepared();
    write(work.dir, OF_THE_CONSOLE);
    for (const [fails, task, needBuild] of [
      ['turbo', TASK, [TYPECHECK, CLIENT]],
      ['turbo', CONSOLE, [TYPECHECK]],
      // The packages build, and the API does not.
      ['turbo run build --filter=@oppenheimer/api', TASK, [TYPECHECK, CLIENT]],
    ]) {
      write(work.folder, { fails });
      const { names } = await graded(work, task);
      assert.deepEqual(
        rows[task].filter((name) => !names.includes(name)),
        needBuild,
      );
    }
  });

  // Regression: a control named a check by the words it had before, and only an hour of `--control` could tell.
  it('have the names by which the controls ask for them', () => {
    const bySurfaces = { api: rows[TASK], web: rows[CONSOLE], 'api,web': rows[BOTH] };
    for (const [control, check] of Object.entries(SPEC.controls)) {
      const { surfaces } = SPEC.tasks.find(({ id }) => control.startsWith(`${id}.`));
      assert.ok(bySurfaces[surfaces].includes(check), `${control} names ${check}`);
    }
  });
});

describe('the patches', { concurrency: true }, () => {
  for (const [what, args, checkouts, refs] of [
    ['on the commit they were made on, in one checkout for each', [], 2, ['main', 'main~1']],
    ['on the one that is asked for', ['--ref', 'main'], 1, ['main', 'main']],
  ])
    it(`are laid ${what}`, async () => {
      const folder = mkdtempSync(join(SCRATCH, 'test-'));
      const { said } = await start(folder, '--reference', ...args).ended;
      assert.equal(said.match(/^checkout .+ at .+$/gm).length, checkouts);
      const laid = reportIn(said).tasks.map(({ id, ref, files }) => [id, ref, files]);
      assert.deepEqual(laid, [
        [TASK, refs[0], ['reference.ts']],
        [CONSOLE, refs[1], ['reference.ts']],
      ]);
    });
});

describe('a checkout for an agent', () => {
  // Regression: a second ticket was started over the first one's work, and in somebody's own clone.
  it('is made in no folder that holds something, and leaves that as it is', async () => {
    const { folder, dir } = await prepared();
    write(dir, { 'apps/api/src/work.ts': MINE });
    const before = git(dir, 'status', '--porcelain', '--branch');
    const { code, said } = await start(folder, '--prepare', dir, '--task', TASK).ended;
    assert.equal(code, 1);
    assert.match(said, new RegExp(`${basename(folder)}/checkout is not empty`));
    assert.equal(git(dir, 'status', '--porcelain', '--branch'), before);
    assert.equal(existsSync(join(folder, 'started')), false, 'nothing was installed there');
  });

  it('starts from a branch by its name, on a history that stops before the eval', async () => {
    git(REPO, 'switch', '-qc', 'other-rules');
    write(REPO, { 'AGENTS.md': 'Other rules.\n' });
    git(REPO, 'add', 'AGENTS.md');
    git(REPO, 'commit', '-qm', 'other rules');
    git(REPO, 'switch', '-q', 'main');
    const { dir } = await prepared('--ref', 'other-rules');
    assert.equal(textAt(dir, 'AGENTS.md'), 'Other rules.\n');
    assert.equal(existsSync(join(dir, EVAL)), false);
    assert.equal(git(dir, 'log', '--format=%s'), 'chore: start of the ticket\nbefore the eval\n');
    // What compares a branch with main has to find the agent's work, and all of it.
    assert.equal(git(dir, 'rev-parse', 'origin/main'), git(dir, 'rev-parse', 'HEAD'));
  });
});

describe('the models', { concurrency: true }, () => {
  const run = (...args) => start(mkdtempSync(join(SCRATCH, 'test-')), '--task', TASK, ...args);

  for (const [what, args, builder, judge] of [
    ['Sonnet builds, and Opus judges', [], 'claude-sonnet-5-6', 'claude-opus-5-6'],
    ['the command names each', ['--model', 'mine', '--judge', 'yours'], 'mine', 'yours'],
    ['nobody judges where that is asked', ['--no-judge'], 'claude-sonnet-5-6', null],
    ['planted mistakes try a judge alone', ['--planted', '--judge', 'yours'], null, 'yours'],
  ])
    it(`${what}, and the report says so`, async () => {
      const { folder, ended } = run(...args);
      const { said } = await ended;
      const calls = textAt(folder, 'asked') ?? '';
      // Only a builder may edit.
      const asked = Object.fromEntries(
        [...calls.matchAll(/--model (\S+) --permission-mode (\S+)/g)].map(
          ([, model, permission]) => [permission, model],
        ),
      );
      assert.deepEqual([asked.acceptEdits ?? null, asked.dontAsk ?? null], [builder, judge], said);
      const report = reportIn(said);
      assert.deepEqual([report.model ?? null, report.judge ?? null], [builder, judge]);
      // A builder starts from today's code, whatever commit the patches were made on.
      assert.equal(report.tasks[0].ref, builder ? 'HEAD' : 'main');
    });

  it('a flag that a run of planted mistakes would leave unread is refused', async () => {
    for (const args of [['--model', 'mine'], ['--no-judge']]) {
      const { folder, ended } = run('--planted', ...args);
      assert.match((await ended).said, /--planted tries the judge: name it with --judge/);
      assert.equal(textAt(folder, 'asked'), null);
    }
  });
});
