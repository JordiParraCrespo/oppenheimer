/**
 * The runner behind `scripts/practices/`: what excuses a hit, whom a ledger
 * fails, that it only shrinks and follows a file that moves, how a checkout is
 * read while it is being worked on, and that every practice there shows, in a
 * spec, what it catches. Each practice's own cases are in the `.test.mjs` beside
 * it. That its rule is written down is in `rules-held.test.mjs`.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REMARK } from '../../ci/run.mjs';
import { checkoutTree } from '../../practices/support/checkout.mjs';
import { linesIn, memoryTree } from '../../practices/support/harness.mjs';
import {
  adviceOf,
  carriedOver,
  compare,
  countByFile,
  findHits,
  ledgerIn,
  loadPractices,
} from './practices.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const PRACTICES = join(ROOT, 'scripts/practices');
const PATH = 'apps/api/src/users/domain/a.policy.ts';

const noDebugger = {
  id: 'no-debugger',
  excusable: true,
  reads: (path) => path.endsWith('.ts'),
  on: { DebuggerStatement: (node, file) => file.hit(node, 'a debugger statement') },
};

test('a hit is excused by a reason above it, and by nothing shorter or meant for another practice', () => {
  const lines = (text, practice = noDebugger) => linesIn(practice, PATH, text);
  assert.deepEqual(lines('debugger;'), [1]);
  assert.deepEqual(lines('// allow(no-debugger): the inspector stops here\ndebugger;'), []);
  assert.deepEqual(lines('// allow(no-debugger): fifteen letters\ndebugger;'), []);
  assert.deepEqual(lines('// allow(no-debugger): fourteen chars\ndebugger;'), [2]);
  assert.deepEqual(lines('// allow(other): the inspector stops here\ndebugger;'), [2]);
  assert.deepEqual(
    lines('// allow(no-debugger): the inspector stops here\nconst a = 1;\ndebugger;'),
    [3],
  );
  const strict = { ...noDebugger, excusable: false };
  const strictHere = {
    ...noDebugger,
    on: { DebuggerStatement: (node, file) => file.hit(node, 'one', { excusable: false }) },
  };
  for (const practice of [strict, strictHere]) {
    assert.deepEqual(
      lines('// allow(no-debugger): the inspector stops here\ndebugger;', practice),
      [2],
    );
  }
});

test('a reason is read in any comment that ends above the hit, and its closing marks say nothing', () => {
  const lines = (text) => linesIn(noDebugger, PATH, text);
  const inBlock = (reason) => `/*\n * allow(no-debugger): ${reason}\n * and more */\ndebugger;`;
  assert.deepEqual(lines(inBlock('the inspector stops here')), []);
  assert.deepEqual(lines('/* allow(no-debugger): the inspector stops here */\ndebugger;'), []);
  assert.deepEqual(lines('/* allow(no-debugger): fourteen chars */\ndebugger;'), [2]);

  const noBreak = {
    id: 'no-break',
    excusable: true,
    reads: () => true,
    on: { JsxSelfClosingElement: (node, file) => file.hit(node, 'a break') },
  };
  const inMarkup = '<p>\n  {/* allow(no-break): one line of the address */}\n  <br />\n</p>;';
  assert.deepEqual(linesIn(noBreak, 'apps/web/src/address.tsx', inMarkup), []);
});

test('the reason may sit above the statement a hit is inside', () => {
  const noAwait = {
    ...noDebugger,
    id: 'no-await',
    on: { AwaitExpression: (node, file) => file.hit(node, 'an await') },
  };
  const text = `async function a() {
  // allow(no-await): one at a time, the vendor refuses two
  const rows = [
    await one(),
    await two(),
  ];
}`;
  assert.deepEqual(linesIn(noAwait, PATH, text), []);
});

test('what a practice prepares from other files reaches its visitors', () => {
  const sameName = {
    id: 'same-name',
    reads: (path) => path === PATH,
    prepare: (tree) => tree.read('packages/shared/src/names.ts'),
    file: (file) => file.text === file.facts && file.hit(1, 'a copy'),
  };
  const tree = memoryTree({
    [PATH]: 'const A = 1;',
    'packages/shared/src/names.ts': 'const A = 1;',
  });
  assert.deepEqual(findHits([sameName], tree), [
    { practice: 'same-name', path: PATH, line: 1, what: 'a copy' },
  ]);
});

const throwsAt = (moment) => ({ id: `throws-at-${moment}`, reads: () => true });

test('a practice that throws is named with the file it was on, and the others go on', () => {
  const inPrepare = {
    ...throwsAt('prepare'),
    prepare: (tree) => tree.list('apps/').map((path) => tree.read(path).missing.length),
  };
  const inFile = { ...throwsAt('file'), file: ({ text }) => text.missing.length };
  const inVisitor = {
    ...throwsAt('visitor'),
    on: {
      DebuggerStatement(node, file) {
        file.hit(node, 'found before it threw');
        return node.missing.length;
      },
    },
  };
  const other = PATH.replace('a.policy', 'b.policy');
  const tree = memoryTree({ [PATH]: 'debugger;\ndebugger;', [other]: 'debugger;' });
  const crashes = [];
  const hits = findHits([inPrepare, inFile, inVisitor, noDebugger], tree, (crash) =>
    crashes.push(crash),
  );
  assert.deepEqual(
    crashes.map(({ practice, where }) => `${practice} ${where}`),
    [
      `throws-at-prepare as it prepared, after it read ${PATH}`,
      `throws-at-file on ${PATH}`,
      `throws-at-visitor on ${PATH}`,
    ],
  );
  assert.ok(crashes.every(({ error }) => error instanceof TypeError));
  const others = hits.filter(({ practice }) => practice === 'no-debugger');
  assert.deepEqual(
    others.map(({ path, line }) => `${path}:${line}`),
    [`${PATH}:1`, `${PATH}:2`, `${other}:1`],
  );
  // A practice's own test has nobody to tell, so it fails there.
  assert.throws(() => findHits([inFile], tree), TypeError);
});

test('a ledger is held against the tree: files with more hits than it holds, and entries that hold too many', () => {
  const counts = countByFile([{ path: 'a.ts' }, { path: 'a.ts' }, { path: 'b.ts' }]);
  assert.deepEqual(counts, { 'a.ts': 2, 'b.ts': 1 });
  assert.deepEqual(compare(counts, { 'a.ts': 2, 'b.ts': 1 }), { over: [], under: [] });
  assert.deepEqual(compare(counts, { 'a.ts': 1, 'b.ts': 1 }), { over: ['a.ts'], under: [] });
  assert.deepEqual(compare(counts, { 'a.ts': 3, 'b.ts': 1, 'gone.ts': 1 }), {
    over: [],
    under: ['a.ts', 'gone.ts'],
  });
});

test('a file that moved keeps the count it had, and no more', () => {
  const moves = new Map([['old.ts', 'new.ts']]);
  const ledger = carriedOver({ 'old.ts': 2, 'stays.ts': 1 }, moves);
  assert.deepEqual(ledger, { 'new.ts': 2, 'stays.ts': 1 });
  assert.deepEqual(compare({ 'new.ts': 3, 'stays.ts': 1 }, ledger).over, ['new.ts']);
  // Main lowered the old entry after this branch had written the new one, and was merged in.
  assert.deepEqual(carriedOver({ 'new.ts': 1, 'old.ts': 2 }, moves), { 'new.ts': 1 });
});

test('every practice has a fix, says what it reads, and has a spec', async () => {
  for (const { id, area, reads } of await loadPractices()) {
    assert.equal(typeof reads, 'function', `${id}: \`reads\` is a function of the path`);
    assert.ok(existsSync(join(PRACTICES, area, `${id}.test.mjs`)), `${id}: no ${id}.test.mjs`);
  }
});

test('a practice that takes an excuse says how to write one, once, and no other offers it', async () => {
  for (const practice of await loadPractices()) {
    const ways = adviceOf(practice).split(`allow(${practice.id}):`).length - 1;
    assert.equal(ways, practice.excusable ? 1 : 0, practice.id);
  }
});

/** One that loses its `excusable: true` also refuses the lines that say why they are right. */
const TAKES_AN_EXCUSE = [
  'account-skips-session-cache',
  'breaking-migration',
  'cast',
  'check-behind-its-catalog',
  'clock-in-domain',
  'clock-not-injected',
  'count-then-insert',
  'dialog-over-a-dialog',
  'effect-sets-state',
  'event-skips-outbox',
  'failure-drawn-as-empty',
  'faked-by-cast',
  'float-money',
  'foreign-table-write',
  'late-answer-wins',
  'limit-in-text',
  'log-shape',
  'lost-cause',
  'picture-without-its-size',
  'plain-error',
  'press-inside-a-press',
  'raw-id',
  'raw-time',
  'read-per-row',
  'recurring-work',
  'repeated-function',
  'repeated-limit',
  'repeated-pattern',
  'repeated-set',
  'rewritten-migration',
  'row-stops-the-rest',
  'stale-name-in-comment',
  'statement-skips-transaction',
  'states-typed-in-sql',
  'undocumented-failure',
  'unnamed-number',
  'unscoped-read',
  'unused-expression-index',
];

test('these practices take an excuse, and no other does', async () => {
  const practices = await loadPractices();
  const found = practices.filter(({ excusable }) => excusable).map(({ id }) => id);
  assert.deepEqual(found, TAKES_AN_EXCUSE);
});

// Regression: on a machine that shows a diff in a tool of its own, in colour, or with the lines between
// two hunks (both set below), the lines a branch added were not told from the old ones.
process.env.GIT_EXTERNAL_DIFF = 'true';

/** A repository of its own whose main has these files, and a branch to work on. */
function throwaway(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-practices-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: root,
      encoding: 'utf8',
    });
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const move = (from, to) => {
    mkdirSync(dirname(join(root, to)), { recursive: true });
    renameSync(join(root, from), join(root, to));
  };
  const commit = () => {
    git('add', '--all');
    git('commit', '-q', '-m', 'one');
  };
  git('init', '-q', '-b', 'main');
  git('config', 'color.ui', 'always');
  git('config', 'diff.interHunkContext', '20');
  for (const [path, text] of Object.entries(files)) write(path, text);
  commit();
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-q', '-b', 'feature');
  return { root, git, write, move, commit };
}

/** Enough lines of its own that git knows a file again with one more in it. */
const sayingOf = (name) => Array.from({ length: 12 }, (_, i) => `${name} says ${i}\n`).join('');

test('a checkout is read as it is on the disk, whatever git was told of it', () => {
  const names = ['stays', 'gone', 'i', 'copied', '$id', '(tabs)/index'];
  const files = Object.fromEntries(names.map((name) => [`src/${name}.ts`, sayingOf(name)]));
  const { root, git, write, move, commit } = throwaway(files);
  move('src/(tabs)/index.ts', 'src/tabs/index.ts');
  commit();
  // None of these is staged.
  rmSync(join(root, 'src/gone.ts'));
  write('src/i.ts', `a line above\n${sayingOf('i')}and one below\n`);
  write('src/copy.ts', sayingOf('copied'));
  move('src/$id.ts', 'src/[id].ts');
  write('src/[id].ts', `${sayingOf('$id')}and one more\n`);
  execFileSync('git', ['init', '-q', join(root, 'another')]);
  write('another/a.ts', 'of another repository');
  // Regression: a practice that asked for each source of a folder got no text for this one, and threw.
  symlinkSync('stays.ts', join(root, 'src/link.ts'));

  const tree = checkoutTree(root);
  const changed = ['src/[id].ts', 'src/copy.ts', 'src/i.ts', 'src/tabs/index.ts'];
  const changedHere = tree.changed().filter((path) => path.startsWith('src/'));
  assert.deepEqual(changedHere.sort(), changed);
  assert.deepEqual(tree.list('src/').sort(), [...changed, 'src/copied.ts', 'src/stays.ts'].sort());
  assert.deepEqual(tree.removed().sort(), ['src/$id.ts', 'src/(tabs)/index.ts', 'src/gone.ts']);
  // A copy did not move: what it says is new here.
  assert.deepEqual([...tree.moves].sort(), [
    ['src/$id.ts', 'src/[id].ts'],
    ['src/(tabs)/index.ts', 'src/tabs/index.ts'],
  ]);
  assert.equal(tree.before('src/copy.ts'), null);
  for (const [path, name] of [
    ['src/[id].ts', '$id'],
    ['src/tabs/index.ts', '(tabs)/index'],
    ['src/gone.ts', 'gone'],
  ]) {
    assert.equal(tree.before(path), sayingOf(name), path);
  }
  const before = tree.treeBefore();
  assert.deepEqual(before.list('src/'), names.map((name) => `src/${name}.ts`).sort());
  assert.equal(before.list('').length, names.length, 'and nothing of the other repository');
  for (const name of names) assert.equal(before.read(`src/${name}.ts`), sayingOf(name), name);
  assert.equal(before.read('src/copy.ts'), null);
  assert.deepEqual([...before.changed(), ...before.removed()], []);
  assert.equal(before.before('src/i.ts'), sayingOf('i'));

  assert.deepEqual([...tree.addedTo('src/i.ts')], [1, 14]);
  assert.deepEqual([...tree.addedTo('src/tabs/index.ts')], []);
  assert.deepEqual([...tree.addedTo('src/[id].ts')], [], 'nor what `[id]` matches as a pattern');
  assert.match(
    git('status', '--porcelain').stdout,
    /^\?\? src\/\[id\]\.ts$/m,
    'its index is left alone',
  );
});

test('a file in the middle of a merge is one file, though git lists it for each side', () => {
  const { root, git, write, commit } = throwaway({ 'src/a.ts': 'one' });
  write('src/a.ts', 'two');
  commit();
  git('checkout', '-q', '-b', 'other', 'main');
  write('src/a.ts', 'three');
  commit();
  assert.match(git('merge', 'feature').stdout, /CONFLICT/);
  assert.deepEqual(checkoutTree(root).list('src/'), ['src/a.ts']);
});

// Regression: in the middle of a merge of main, a breach of main's failed the branch as its own.
test('what a merge of main brings is not of the branch before it is committed either', () => {
  const { root, git, write, commit } = throwaway({ 'src/a.ts': 'one' });
  write('src/own.ts', 'of the branch');
  commit();
  git('checkout', '-q', 'main');
  write('src/a.ts', 'two');
  commit();
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-q', 'feature');
  assert.equal(git('merge', '--no-commit', 'origin/main').status, 0);
  assert.deepEqual(checkoutTree(root).changed(), ['src/own.ts']);

  git('update-ref', '-d', 'refs/remotes/origin/main');
  assert.deepEqual(checkoutTree(root).changed(), ['src/own.ts'], 'the `main` that is here will do');
});

const LEDGER = 'scripts/practices/code/no-debugger.ledger.json';

/** A repository whose main has the command, a practice against `debugger` in `src/`, and these files. */
function withCommand(files) {
  const repository = throwaway({
    '.gitignore': 'node_modules\n',
    'scripts/practices/code/no-debugger.mjs': `export default {
  rule: 'README.md#Rules', fix: 'Take it out.', excusable: true,
  reads: (path) => path.startsWith('src/'),
  on: { DebuggerStatement: (node, file) => file.hit(node, 'a debugger statement') },
};`,
    ...files,
  });
  const { root, git, commit } = repository;
  for (const path of [
    '.agents/hooks',
    'scripts/lib',
    'scripts/checks/repo/practices.mjs',
    'scripts/practices/support',
  ]) {
    cpSync(join(ROOT, path), join(root, path), { recursive: true });
  }
  symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'));
  commit();
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const run = (args, from = root) => {
    const command = [join(from, 'scripts/checks/repo/practices.mjs'), ...args];
    const { status, stdout, stderr } = spawnSync(process.execPath, command, { encoding: 'utf8' });
    return { status, said: stdout + stderr };
  };
  const ledger = (path = LEDGER) => JSON.parse(readFileSync(join(root, path), 'utf8'));
  return { ...repository, run, ledger };
}

test('the command follows a move, outlives a crash and runs from a linked folder', () => {
  const was = `${sayingOf('// it')}debugger;\ndebugger;\n`;
  const SECRETS = 'scripts/practices/code/no-secret.ledger.json';
  const { root, git, write, move, run, ledger } = withCommand({
    'src/old.mjs': was,
    [LEDGER]: '{ "src/old.mjs": 2 }',
    'scripts/practices/code/no-secret.mjs': `export default {
  rule: 'README.md#Rules', fix: 'Take it out.', reads: (path) => path.startsWith('src/'),
  file({ text, hit }) { if (text.includes('throws')) text.missing.length; hit(1, 'a secret'); },
};`,
    [SECRETS]: '{ "src/old.mjs": 1 }',
  });

  move('src/old.mjs', 'src/new.mjs');
  const moved = run(['--changed']);
  assert.equal(moved.status, 1);
  assert.match(moved.said, /src\/old\.mjs is now src\/new\.mjs/);
  assert.doesNotMatch(moved.said, /a debugger statement|a secret/);
  assert.equal(run(['--shrink']).status, 0);
  assert.deepEqual(ledger(), { 'src/new.mjs': 2 });

  write('src/new.mjs', `${was}// throws\n`);
  const crashed = run(['--shrink']);
  assert.equal(crashed.status, 1);
  assert.match(crashed.said, /no-secret threw on src\/new\.mjs.*TypeError.*no-secret\.mjs:3/);
  assert.deepEqual(ledger(SECRETS), { 'src/new.mjs': 1 }, 'half a count is not written');

  git('add', 'src');
  write('src/new.mjs', `${was}debugger;\n`);
  const { status, said } = run([]);
  assert.equal(status, 1);
  assert.match(said, /allow\(no-debugger\): <why>/);
  assert.match(said, /src\/new\.mjs {2}\(and 2 from before this branch\)\n {6}line 15: a debugger/);

  const link = `${root}-link`;
  symlinkSync(root, link);
  after(() => rmSync(link));
  assert.equal(run(['--only', 'no-such-practice'], link).status, 2);
});

test('what stops the command is told in one line that says what to do', () => {
  const { root, git, write, run } = withCommand({ [LEDGER]: '{ "src/a.mjs": 1 }' });
  const saidAsItStops = (args) => {
    const { status, said } = run(args);
    assert.equal(status, 2, said);
    return said;
  };
  assert.equal(
    saidAsItStops(['--only', 'no-such-practice']),
    'check-practices: no practice in scripts/practices/ is called no-such-practice. It goes by the name of its file\n',
  );
  assert.equal(
    saidAsItStops(['--freeze', 'no-debugger']),
    `check-practices: no-debugger has a ledger, which only shrinks (--shrink). Where the practice itself finds more now, remove ${LEDGER} first\n`,
  );
  write('scripts/practices/code/half-written.mjs', 'export default { fix: "Write it." };');
  assert.match(
    saidAsItStops([]),
    /^check-practices: scripts\/practices\/code\/half-written\.mjs has no `rule`\. .*\n$/,
  );
  rmSync(join(root, 'scripts/practices/code/half-written.mjs'));
  write(LEDGER, '{\n<<<<<<< HEAD\n  "src/a.mjs": 1\n=======\n  "src/a.mjs": 2\n>>>>>>> main\n}\n');
  assert.match(
    saidAsItStops(['--shrink']),
    /^check-practices: scripts\/practices\/code\/no-debugger\.ledger\.json is not JSON \(.+\)\..* both.* the higher number .* --shrink\n$/,
  );
  git('update-ref', '-d', 'refs/remotes/origin/main');
  git('branch', '--quiet', '-D', 'main');
  assert.match(saidAsItStops([]), /^check-practices: no main to compare against.*\n$/);

  write('scripts/practices/code/half-written.mjs', 'export default {');
  assert.match(run([]).said, /half-written\.mjs:1\n/, 'a mistake in the code keeps its trace');
});

/** The line about them, as the pipeline's report takes it over. */
const tooHighBefore = (count) =>
  new RegExp(`^${REMARK}.* too high before this branch: ${count}\\. .* --shrink$`, 'm');

// Regression: only an entry of a file that the branch had touched was its own. A missing spec got
// written, the entry stayed, and the next branch could take the spec away again with all green.
test('an entry that is too high fails the branch that made it so, wherever it mended the hit', () => {
  const PRACTICE = 'scripts/practices/code/untested.mjs';
  const { root, git, write, commit, run } = withCommand({
    'src/a.mjs': '',
    'src/b.mjs': 'throws',
    [PRACTICE]: `export default {
  rule: 'README.md#Rules', fix: 'Write its test.', reads: (path) => /^src.\\w+.mjs$/.test(path),
  prepare: (tree) => new Set(tree.list('src/')),
  file({ path, text, facts, hit }) {
    if (text === 'throws') throw new Error(text);
    if (!facts.has(path.replace('.mjs', '.test.mjs'))) hit(1, 'no test');
  },
};`,
    'scripts/practices/code/untested.ledger.json': '{ "src/a.mjs": 1, "src/b.mjs": 1 }',
  });
  write('src/a.test.mjs', '');
  write('src/b.test.mjs', '');
  write('src/b.mjs', '');
  commit();
  const mended = run([]);
  assert.equal(mended.status, 1, mended.said);
  assert.match(mended.said, /untested: src\/a\.mjs is down to 0 from 1\. .* --shrink/);
  assert.doesNotMatch(mended.said, /src\/b/, 'it threw there, so nothing tells what main had');

  // Merged all the same, it is nobody's after that, also not of whoever edits the file.
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  write('src/a.mjs', '// The work of somebody else.\n');
  const later = run([]);
  assert.equal(later.status, 0, later.said);
  assert.match(later.said, tooHighBefore(2));

  // What main counted is not known by a practice that counts otherwise now.
  for (const code of [
    PRACTICE,
    'scripts/practices/support/paths.mjs',
    'scripts/checks/repo/practices.mjs',
    '.agents/hooks/file-kinds.mjs',
  ]) {
    write(code, `${readFileSync(join(root, code), 'utf8')}// Mended.\n`);
    assert.match(run([]).said, /untested: src\/a\.mjs is down to 0 from 1\./, code);
    git('checkout', '-q', '--', code);
  }
});

// Regression: each of the two had written 2 for 3, git merged that without a word, and main was red
// for whoever came next.
test('a number that two branches lowered to the same one fails nobody who comes next', () => {
  const without = (hit) =>
    ['one', 'two', 'three']
      .map((name) => sayingOf(`// ${name}`) + (name === hit ? '' : 'debugger;\n'))
      .join('');
  const { root, git, write, move, commit, run, ledger } = withCommand({
    'src/a.mjs': without('none'),
    [LEDGER]: '{ "src/a.mjs": 3 }',
  });
  for (const hit of ['one', 'two']) {
    git('checkout', '-q', '-b', hit, 'origin/main');
    write('src/a.mjs', without(hit));
    assert.equal(run(['--shrink']).status, 0);
    commit();
  }
  assert.equal(git('merge', '--no-edit', 'one').status, 0);
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');

  const merged = readFileSync(join(root, 'src/a.mjs'), 'utf8');
  write('src/a.mjs', `${merged}// The work of somebody else.\n`);
  const next = run(['--changed']);
  assert.equal(next.status, 0, next.said);
  assert.match(
    next.said,
    /^1 practices hold in the 1 file that this branch changed; 1 known hits /,
  );
  assert.match(next.said, tooHighBefore(1));
  const lowered = run(['--shrink']);
  assert.equal(lowered.status, 0);
  assert.doesNotMatch(lowered.said, /too high/);
  assert.deepEqual(ledger(), { 'src/a.mjs': 1 });
  git('checkout', '-q', '--', LEDGER);

  move('src/a.mjs', 'src/c.mjs');
  const moved = run(['--changed']);
  assert.match(moved.said, /src\/a\.mjs is now src\/c\.mjs/);
  assert.doesNotMatch(moved.said, /is down to/, 'it is too high by no more than it was');
  write('src/c.mjs', merged.replaceAll('debugger;\n', ''));
  assert.match(run(['--changed']).said, /src\/c\.mjs is down to 0 from 2\. .* --shrink/);
  rmSync(join(root, 'src/c.mjs'));
  assert.match(run(['--changed']).said, /src\/a\.mjs is down to 0 from 2\. .* --shrink/);
});

test('an entry that the branch made less too high is not its own either', () => {
  const { write, run } = withCommand({
    'src/a.mjs': 'debugger;\n',
    [LEDGER]: '{ "src/a.mjs": 3 }',
  });
  write(LEDGER, '{ "src/a.mjs": 2 }');
  const { status, said } = run([]);
  assert.equal(status, 0, said);
  assert.match(said, tooHighBefore(1));
});

// Regression: a branch cut from a `main` with a breach was told of it as of one of its own, and
// mended somebody else's file in its own pull request.
test('a breach that main has too is told from one of the branch, and fails all the same', () => {
  const PRACTICE = 'scripts/practices/code/no-debugger.mjs';
  const { root, write, move, run } = withCommand({
    'src/a.mjs': 'debugger;\n',
    'src/b.mjs': `${sayingOf('// b')}debugger;\ndebugger;\n`,
    'src/c.mjs': 'debugger;\n',
    'src/exchanged.mjs': 'debugger;\ndebugger;\n',
    'src/fewer.mjs': 'debugger;\ndebugger;\ndebugger;\n',
    'src/taken-out.mjs': 'debugger;\n',
    [LEDGER]: '{ "src/b.mjs": 1, "src/fewer.mjs": 1, "src/taken-out.mjs": 1 }',
  });
  move('src/b.mjs', 'src/moved.mjs');
  write('src/c.mjs', 'debugger;\ndebugger;\n');
  write('src/exchanged.mjs', 'debugger;\nif (isOwn) debugger;\n');
  write('src/fewer.mjs', 'debugger;\ndebugger;\n');
  write(LEDGER, '{ "src/b.mjs": 1, "src/fewer.mjs": 1 }');
  write('src/own.mjs', 'debugger;\n');
  const { status, said } = run([]);
  assert.equal(status, 1);
  const NOTE =
    '  (broken on main too, where this branch left it: merge main, or see the `main-red` issue)';
  assert.deepEqual(said.match(/^ {4}src\/\S+\.mjs(?! is now).*/gm), [
    `    src/a.mjs${NOTE}`,
    '    src/c.mjs',
    '    src/exchanged.mjs  (and 1 from before this branch)',
    `    src/fewer.mjs${NOTE}`,
    `    src/moved.mjs${NOTE}`,
    '    src/own.mjs',
    // Regression: a conflict in a ledger, resolved with one side only, was told as a breach of the branch.
    '    src/taken-out.mjs  (none of these lines is new. Its number was 1 where this branch left main, and is 0: where a merge took that out, put it back)',
  ]);

  // What main counted is not known by a practice that counts otherwise now.
  write(PRACTICE, `${readFileSync(join(root, PRACTICE), 'utf8')}// Mended.\n`);
  assert.doesNotMatch(run([]).said, /on main too/);
});

test('files laid over the checkout are refused what a branch that wrote them would be', async () => {
  const { root } = withCommand({
    'src/a.mjs': 'debugger;\n',
    'src/b.mjs': 'debugger;\n',
    'src/c.mjs': '// Left alone.',
    [LEDGER]: '{ "src/a.mjs": 1, "src/b.mjs": 1 }',
    'scripts/practices/code/what-it-saw.mjs': `export default {
  rule: 'a.md#A', fix: 'Nothing.', reads: (path) => path === 'src/new.mjs',
  prepare: ({ list, read, before }) =>
    [...list('src/'), read('src/c.mjs'), before('src/b.mjs'), before('src/new.mjs')],
  file({ facts, hit }) { hit(1, facts.map(String).join(' ')); },
};`,
  });
  const harness = pathToFileURL(join(root, 'scripts/practices/support/harness.mjs')).href;
  const { refusedIn } = await import(harness);
  const refused = await refusedIn({
    'src/a.mjs': '// Said otherwise.\ndebugger;\n',
    'src/b.mjs': 'debugger;\ndebugger;\n',
    'src/new.mjs': 'debugger;\n',
  });
  const saw = 'src/a.mjs src/b.mjs src/c.mjs src/new.mjs // Left alone. debugger;\n null';
  assert.deepEqual(
    refused.map(({ path, line, what, fix }) => `${path}:${line} ${what}: ${fix}`),
    [
      'src/b.mjs:1 a debugger statement: Take it out.',
      'src/b.mjs:2 a debugger statement: Take it out.',
      'src/new.mjs:1 a debugger statement: Take it out.',
      `src/new.mjs:1 ${saw}: Nothing.`,
    ],
  );
});

// Regression: a branch wrote the higher number itself, or a first ledger for a practice of main, and
// its new breach passed every check.
test('a number that is raised by hand does not count, but on a branch that changes the practice', () => {
  const PRACTICE = 'scripts/practices/code/no-debugger.mjs';
  const { root, git, move, write, run, ledger } = withCommand({
    'src/a.mjs': `${sayingOf('// a')}debugger;\n`,
    [LEDGER]: '{ "src/a.mjs": 1 }',
  });
  move('src/a.mjs', 'src/moved.mjs');
  write('src/moved.mjs', `${sayingOf('// a')}debugger;\ndebugger;\n`);
  write('src/new.mjs', 'debugger;\n');
  git('add', 'src');
  write(LEDGER, '{ "src/moved.mjs": 2, "src/new.mjs": 1 }');
  const raised = run([]);
  assert.equal(raised.status, 1);
  const TAKEN_BACK =
    'which does not count: node scripts/checks/repo/practices.mjs --shrink takes it back)';
  assert.deepEqual(raised.said.match(/^ {4}src\/.*/gm), [
    `    src/moved.mjs  (and 1 from before this branch)  (this branch raised its number from 1 to 2, ${TAKEN_BACK}`,
    `    src/new.mjs  (this branch raised its number from 0 to 1, ${TAKEN_BACK}`,
  ]);
  assert.equal(run(['--shrink']).status, 1);
  assert.deepEqual(ledger(), { 'src/moved.mjs': 1 });

  write(PRACTICE, `${readFileSync(join(root, PRACTICE), 'utf8')}// It finds more now.\n`);
  write(LEDGER, '{ "src/moved.mjs": 2, "src/new.mjs": 1 }');
  assert.equal(run([]).status, 0);
});

test('a practice may move to another area: its numbers are still held to those of main', () => {
  const MOVED = 'scripts/practices/tests/no-debugger';
  const { move, write, run, ledger } = withCommand({
    'src/a.mjs': 'debugger;\ndebugger;\n',
    [LEDGER]: '{ "src/a.mjs": 2 }',
  });
  move('scripts/practices/code/no-debugger.mjs', `${MOVED}.mjs`);
  move(LEDGER, `${MOVED}.ledger.json`);
  assert.equal(run([]).status, 0);

  write('src/a.mjs', 'debugger;\ndebugger;\ndebugger;\n');
  write(`${MOVED}.ledger.json`, '{ "src/a.mjs": 3 }');
  const raised = run([]);
  assert.equal(raised.status, 1);
  assert.match(raised.said, /this branch raised its number from 2 to 3/);

  write('src/a.mjs', 'debugger;\n');
  assert.equal(run(['--shrink']).status, 0);
  assert.deepEqual(ledger(`${MOVED}.ledger.json`), { 'src/a.mjs': 1 });
});

test('a ledger that stayed behind when its practice moved is not read beside the new one', () => {
  const { move, write, run } = withCommand({
    'src/a.mjs': 'debugger;\n',
    [LEDGER]: '{ "src/a.mjs": 2 }',
  });
  move('scripts/practices/code/no-debugger.mjs', 'scripts/practices/tests/no-debugger.mjs');
  write('scripts/practices/tests/no-debugger.ledger.json', '{ "src/a.mjs": 1 }');
  const { status, said } = run([]);
  assert.equal(status, 2);
  assert.match(said, /no-debugger has two ledgers/);
  for (const area of ['code', 'tests'])
    assert.ok(said.includes(`scripts/practices/${area}/no-debugger.ledger.json`), area);
});

test('what main counts is read where the practice was there', () => {
  const counts = { 'src/a.ts': 2 };
  const ledgerAt = (path) => ledgerIn(memoryTree({ [path]: JSON.stringify(counts) }), 'cast');
  assert.deepEqual(ledgerAt('scripts/practices/cast.ledger.json'), counts, 'from before the areas');
  assert.deepEqual(ledgerAt('scripts/practices/api/cast.ledger.json'), counts);
  assert.deepEqual(ledgerAt('scripts/practices/code/forecast.ledger.json'), {});
  assert.deepEqual(ledgerAt('scripts/evals/one/cast.ledger.json'), {});
});

// A branch from before the areas adds its practice at the root, where nothing would read it.
test('a practice that is not right in an area, or is in two, is refused by name', () => {
  const { root, write, run } = withCommand({});
  const refusal = () => {
    const { status, said } = run([]);
    assert.equal(status, 2);
    return said;
  };
  write('scripts/practices/api/no-debugger.mjs', 'export default {};');
  assert.match(refusal(), /two practices are called no-debugger/);
  write('scripts/practices/one.mjs', 'export default {};');
  assert.match(refusal(), /practices\/one\.mjs is not in an area: .*<area>\/<id>\.mjs/);
  rmSync(join(root, 'scripts/practices/one.mjs'));
  write('scripts/practices/code/deep/one.mjs', 'export default {};');
  assert.match(refusal(), /practices\/code\/deep\/one\.mjs is not in an area/);
});

test('a line that moved into another file is new there, and is told where it came from', () => {
  const { write, run } = withCommand({
    'src/a.mjs': 'if (one) debugger;\nif (two) debugger;\n',
    [LEDGER]: '{ "src/a.mjs": 2 }',
  });
  write('src/a.mjs', 'if (one) debugger;\n');
  write('src/part.mjs', '  if (two) debugger;\nif (three) debugger;\n');
  const { status, said } = run(['--changed']);
  assert.equal(status, 1);
  assert.deepEqual(said.match(/^ {6}line .*/gm), [
    '      line 1: a debugger statement (moved here from src/a.mjs, and new here: mend it with the move)',
    '      line 2: a debugger statement',
  ]);
  assert.match(said, /src\/a\.mjs is down to 1 from 2\. .* --shrink/);
});

test('--shrink only ever lowers a number, and --freeze writes the first ledger of a practice that is new', () => {
  const PRACTICE = 'scripts/practices/code/no-debugger.mjs';
  const { root, write, run, ledger } = withCommand({
    'src/a.mjs': 'debugger;\ndebugger;\n',
    [LEDGER]: '{ "src/a.mjs": 2 }',
  });
  write('src/a.mjs', 'debugger;\ndebugger;\ndebugger;\n');
  assert.equal(run(['--shrink']).status, 1);
  assert.deepEqual(ledger(), { 'src/a.mjs': 2 });
  assert.equal(run(['--freeze', 'no-debugger']).status, 2);
  assert.deepEqual(ledger(), { 'src/a.mjs': 2 });

  write('src/a.mjs', 'debugger;\n');
  assert.deepEqual(run(['--shrink']), {
    status: 0,
    said: '1 practices hold in the whole tree; 1 known hits are left in their ledgers.\n',
  });
  assert.deepEqual(ledger(), { 'src/a.mjs': 1 });
  rmSync(join(root, LEDGER));
  assert.match(
    run(['--freeze', 'no-debugger']).said,
    /^check-practices: no-debugger is on main, and this branch does not change it: mend what it finds/,
  );
  write(PRACTICE, `${readFileSync(join(root, PRACTICE), 'utf8')}// It finds more now.\n`);
  const frozen = run(['--freeze', 'no-debugger']);
  assert.equal(frozen.status, 0);
  assert.match(frozen.said, /; 1 known hits are left/);
  assert.deepEqual(ledger(), { 'src/a.mjs': 1 });

  write('src/a.mjs', '');
  assert.equal(run(['--shrink']).status, 0);
  assert.ok(
    !existsSync(join(root, LEDGER)),
    'the last breach is mended, and nothing may come back',
  );
});

test('--changed reads the files of the branch, and says and lowers nothing of the others', () => {
  const { write, commit, run, ledger } = withCommand({
    'src/a.mjs': 'debugger;\ndebugger;\n',
    'src/others.mjs': 'debugger;\n',
    'src/not-in-the-ledger.mjs': 'debugger;\n',
    [LEDGER]: '{ "src/a.mjs": 2, "src/others.mjs": 2 }',
  });
  assert.match(run([]).said, /src\/not-in-the-ledger\.mjs .*\n {6}line 1/);
  assert.deepEqual(run(['--changed']), {
    status: 0,
    said: '1 practices hold in the 0 files that this branch changed; 0 known hits are left in their ledgers. A change can break a file that it does not touch: `pnpm check:practices` reads them all.\n',
  });

  write('src/a.mjs', 'debugger;\n');
  commit();
  write('src/new.mjs', 'debugger;\n');
  const { status, said } = run(['--changed', '--shrink']);
  assert.equal(status, 1);
  assert.match(said, /src\/new\.mjs\n {6}line 1/);
  assert.doesNotMatch(said, /others|not-in-the-ledger/);
  assert.deepEqual(ledger(), { 'src/a.mjs': 1, 'src/others.mjs': 2 });
});
