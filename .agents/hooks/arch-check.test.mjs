// The architecture check's decisions (`arch-check.mjs`): which packages it
// finds, what counts as their change, when a package that passed is cruised
// again, when depcruise can run without turbo building first, when the
// practices are checked, and when a session is told of a failure. What is new in
// a report is in `already-told.test.mjs`, the hook end to end in
// `shell-hooks.test.mjs`, and what holds the packages of the repository to it in
// `arch-check.packages.test.mjs`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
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
import { after, describe, it } from 'node:test';
import {
  changedPaths,
  check,
  depsBuilt,
  discoverPackages,
  fingerprint,
  touches,
} from './arch-check.mjs';

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'arch-check-unit-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: root,
      encoding: 'utf8',
    });
  const write = (path, body = 'x') => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  };
  git('init', '-q', '-b', 'main');
  return { root, git, write };
}

describe('discoverPackages', () => {
  const { root, git, write } = repo();
  after(() => rmSync(root, { recursive: true, force: true }));
  write('apps/api/.dependency-cruiser.cjs', 'module.exports = {}');
  write('apps/api/package.json', '{"name":"@x/api"}');
  write(
    'apps/console/.dependency-cruiser.cjs',
    "module.exports = require('@oppenheimer/tsconfig/depcruise/frontend-app.cjs')({ units: require('./units.cjs') })",
  );
  write('node_modules/x/.dependency-cruiser.cjs', '');
  write('.gitignore', 'node_modules\n');
  git('add', '.gitignore', 'apps/api');

  it('finds every config, tracked or new, and skips ignored ones', () => {
    assert.deepEqual(
      discoverPackages(root).map((pkg) => pkg.dir),
      ['apps/api', 'apps/console'],
    );
  });

  it('watches the source and the config, and the shared rules a config loads', () => {
    const [api, app] = discoverPackages(root);
    assert.deepEqual(api, {
      dir: 'apps/api',
      name: '@x/api',
      folders: ['src'],
      watch: ['apps/api/src', 'apps/api/.dependency-cruiser.cjs'],
      frontend: false,
    });
    assert.deepEqual(app.watch, [
      'apps/console/src',
      'apps/console/.dependency-cruiser.cjs',
      'packages/tsconfig/depcruise',
      'apps/console/units.cjs',
    ]);
    assert.equal(app.frontend, true);
  });

  // Regression: the phone app has no `src/`, so a changed screen was not cruised.
  it('takes the folders from the `arch` script of a package', () => {
    const arch = 'depcruise app features --config .dependency-cruiser.cjs --output-type err-long';
    write('apps/phone/.dependency-cruiser.cjs', 'module.exports = {}');
    write('apps/phone/package.json', JSON.stringify({ scripts: { arch } }));
    const phone = discoverPackages(root).find(({ dir }) => dir === 'apps/phone');
    assert.deepEqual(phone.folders, ['app', 'features']);
    assert.deepEqual(phone.watch.slice(0, 2), ['apps/phone/app', 'apps/phone/features']);
  });
});

describe('changedPaths and touches', () => {
  const { root, git, write } = repo();
  after(() => rmSync(root, { recursive: true, force: true }));
  write('a/src/old.ts');
  write('b/keep.ts');
  git('add', 'a', 'b');
  git('commit', '-q', '-m', 'init');

  it('names both sides of a rename, and untracked files one by one', () => {
    git('mv', 'a/src/old.ts', 'b/new.ts');
    write('c/deep/new.ts');
    assert.deepEqual(changedPaths(root).sort(), ['a/src/old.ts', 'b/new.ts', 'c/deep/new.ts']);
  });

  // Regression: git says ` R` of it, and the old path came back without its first three letters.
  it('names both sides of a rename that only `git add -N` knows of', () => {
    renameSync(join(root, 'b/keep.ts'), join(root, 'b/kept.ts'));
    git('add', '-N', 'b/kept.ts');
    const inB = changedPaths(root).filter((path) => path.startsWith('b/ke'));
    assert.deepEqual(inB.sort(), ['b/keep.ts', 'b/kept.ts']);
  });

  it('matches a watched path or anything under it, not a sibling with its prefix', () => {
    assert.equal(touches(['a/src/x.ts'], ['a/src']), true);
    assert.equal(touches(['a/src'], ['a/src']), true);
    assert.equal(touches(['a/srcs/x.ts'], ['a/src']), false);
  });
});

describe('fingerprint', () => {
  const { root, git, write } = repo();
  after(() => rmSync(root, { recursive: true, force: true }));
  write('pkg/src/index.ts');
  git('add', 'pkg');
  git('commit', '-q', '-m', 'init');
  const now = () => fingerprint(root, ['pkg/src']);

  it('stays the same while nothing under the watch changes', () => {
    const before = now();
    write('elsewhere.ts');
    assert.equal(now(), before);
  });

  it('changes with an edit', () => {
    const before = now();
    write('pkg/src/index.ts', 'y');
    assert.notEqual(now(), before);
  });

  it('changes when an untracked file moves, though its content does not', () => {
    write('pkg/src/adapters/a.ts', 'same');
    const before = now();
    mkdirSync(join(root, 'pkg/src/domain'));
    renameSync(join(root, 'pkg/src/adapters/a.ts'), join(root, 'pkg/src/domain/a.ts'));
    assert.notEqual(now(), before);
  });

  // Regression: git cannot hash a link to nowhere, nor a folder, and the whole check stopped there.
  it('takes a link by where it leads, and a repository inside this one by its name', () => {
    const link = join(root, 'pkg/src/link.ts');
    symlinkSync('nowhere.ts', link);
    git('init', '-q', 'pkg/src/inside');
    const before = now();
    rmSync(link);
    symlinkSync('nowhere-else.ts', link);
    assert.notEqual(now(), before);
  });
});

describe('depsBuilt', () => {
  const root = mkdtempSync(join(tmpdir(), 'arch-check-deps-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  const pkg = (dir, json) => {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, 'package.json'), JSON.stringify(json));
  };
  const link = (from, name, to) => {
    mkdirSync(join(root, from, 'node_modules', dirname(name)), { recursive: true });
    symlinkSync(join(root, to), join(root, from, 'node_modules', name));
  };
  const built = { scripts: { build: 'tsc' }, exports: { '.': './dist/index.js' } };
  pkg('app', { dependencies: { '@x/lib': 'workspace:*', react: '^19' } });
  pkg('lib', { ...built, dependencies: { '@x/base': 'workspace:*' } });
  pkg('base', built);
  pkg('config', { exports: { '.': './index.cjs' } });
  link('app', '@x/lib', 'lib');
  link('lib', '@x/base', 'base');

  it('is false while a package reached through another has no dist yet', () => {
    mkdirSync(join(root, 'lib/dist'));
    assert.equal(depsBuilt(join(root, 'app')), false);
  });

  it('is true once every package that builds has its dist', () => {
    mkdirSync(join(root, 'base/dist'));
    assert.equal(depsBuilt(join(root, 'app')), true);
  });

  it('asks nothing of a package that does not build, nor of the package itself', () => {
    pkg('app', { ...built, dependencies: { '@x/config': 'workspace:*' } });
    link('app', '@x/config', 'config');
    assert.equal(depsBuilt(join(root, 'app')), true);
  });
});

describe('the practices', () => {
  const { root, git, write } = repo();
  after(() => rmSync(root, { recursive: true, force: true }));
  // A check that fails while a `BROKEN` file is there, and counts its runs.
  write(
    'scripts/checks/repo/practices.mjs',
    `import { appendFileSync, existsSync } from 'node:fs';
     appendFileSync('runs.log', process.argv.slice(2).join(' ') + '\\n');
     if (existsSync('BROKEN')) { console.error('✗ a-practice: write it so'); process.exit(1); }`,
  );
  write('.gitignore', 'node_modules\nruns.log\nBROKEN\n');
  write('scripts/a.mjs', 'export const a = 1;\n');
  write('README.md');
  git('add', '.gitignore', 'README.md', 'scripts');
  git('commit', '-q', '-m', 'init');
  const runs = () => {
    if (!existsSync(join(root, 'runs.log'))) return 0;
    return readFileSync(join(root, 'runs.log'), 'utf8').trim().split('\n').length;
  };
  const edit = (text) => write('scripts/a.mjs', text);

  it('are not checked without a main to compare with, and a local one will do', async () => {
    git('branch', '-m', 'work');
    edit('export const a = 2;\n');
    assert.equal(await check(root), null);
    assert.equal(runs(), 0);
    git('branch', 'main');
    assert.notEqual(await check(root), null, 'it asks for the install');
    git('branch', '-D', 'main');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  });

  it('are said to be skipped before the install, instead of failing', async () => {
    assert.match((await check(root)).systemMessage, /TypeScript is not installed/);
    write('node_modules/typescript/package.json', '{}');
  });

  it('are checked over the files the branch changed, once for each state that passed', async () => {
    assert.equal(await check(root), null);
    assert.equal(await check(root), null);
    assert.equal(readFileSync(join(root, 'runs.log'), 'utf8'), '--changed\n');
    edit('export const a = 3;\n');
    assert.equal(await check(root), null);
    assert.equal(runs(), 2);
  });

  it('are not checked when no source changed', async () => {
    edit('export const a = 1;\n');
    write('README.md', 'words');
    assert.equal(await check(root), null);
    assert.equal(runs(), 2);
  });

  // A folder is an app or a package by its manifest, and the lists of them are held too.
  it('are checked where the one new file is of a kind they read, a manifest too', async () => {
    for (const file of [
      'apps/api/src/a.ts',
      'apps/web/src/a.tsx',
      'apps/runner/a.go',
      'packages/translations/en/a.json',
      'apps/new/package.json',
      'packages/go/new/go.mod',
    ]) {
      const before = runs();
      write(file, '{}');
      assert.equal(await check(root), null);
      assert.equal(runs(), before + 1, file);
      rmSync(join(root, file));
    }
  });

  it('block the stop with what they say, each time they are asked by hand', async () => {
    write('BROKEN');
    edit('export const a = 4;\n');
    for (const _ of [1, 2]) {
      const { decision, reason } = await check(root);
      assert.equal(decision, 'block');
      assert.match(reason, /checks\/repo\/practices\.mjs --changed\n✗ a-practice: write it so/);
    }
    rmSync(join(root, 'BROKEN'));
    assert.equal(await check(root), null);
  });
});

describe('a failure', () => {
  const { root, git, write } = repo();
  after(() => rmSync(root, { recursive: true, force: true }));
  write(
    'scripts/checks/repo/practices.mjs',
    `import { appendFileSync, readFileSync } from 'node:fs';
     appendFileSync('runs.log', 'run\\n');
     const report = readFileSync('REPORT', 'utf8');
     if (report) { console.error(report); process.exit(1); }`,
  );
  const LAYOUTS = {
    'scripts/checks/api/structure.mjs': 'apps/api/src/a.ts',
    'scripts/checks/frontend/structure.mjs': 'packages/frontend/a.ts',
  };
  for (const script of Object.keys(LAYOUTS))
    write(
      script,
      `import { existsSync } from 'node:fs';
       if (existsSync('MISPLACED')) { console.error('1 problem'); process.exit(1); }`,
    );
  write('.gitignore', 'node_modules\nruns.log\nREPORT\nMISPLACED\n');
  write('node_modules/typescript/package.json', '{}');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');

  /** The practices fail on these lines from now on, given as `file:line`; on none, they hold. */
  const failOn = (...hits) => {
    const found = hits.map((hit) => hit.split(':'));
    const lines = found.map(([file, line]) => `    ${file}\n      line ${line}: a nested ternary`);
    write('REPORT', hits.length > 0 ? ['✗ a-practice: write it so', ...lines].join('\n') : '');
  };
  let edits = 0;
  /** Changes a file that the practices read, and that is none of those they fail on. */
  const editsAnother = () => write('scripts/another.mjs', `export const a = ${++edits};\n`);
  const commitsAll = () => {
    editsAnother();
    git('add', '.');
    git('commit', '-q', '-m', 'work');
  };
  let sessions = 0;
  /** What a session is told at the end of a turn, in which it edited something else. */
  function session() {
    const memory = join(root, 'node_modules', `session-${++sessions}`);
    return async (works = editsAnother) => {
      works();
      const answer = await check(root, memory);
      return answer && answer.reason.split('\n\n').at(-1).split('\n').slice(1).join('\n');
    };
  }
  const report = () => readFileSync(join(root, 'REPORT'), 'utf8');

  it('is said once in a session, whatever else changes and wherever its line moves', async () => {
    const stop = session();
    failOn('scripts/half-done.mjs:4');
    assert.equal(await stop(), report());
    assert.equal(await stop(), null);
    failOn('scripts/half-done.mjs:9');
    assert.equal(await stop(), null);
    assert.notEqual(await session()(), null, 'nobody told the other session');
  });

  it('is said with the ones before it when it is new', async () => {
    const stop = session();
    failOn('scripts/half-done.mjs:4');
    await stop();
    failOn('scripts/half-done.mjs:4', 'scripts/new.mjs:1');
    assert.equal(await stop(), report());
  });

  it('is what a report shows that is too long to show whole', async () => {
    const stop = session();
    const known = Array.from({ length: 20 }, (_, at) => `scripts/half-done.mjs:${at + 1}`);
    failOn(...known);
    await stop();
    failOn('scripts/new.mjs:1');
    const news = report();
    failOn(...known, 'scripts/new.mjs:1');
    const rest = '… and 40 more lines. All of them: node scripts/checks/repo/practices.mjs --changed';
    assert.equal(await stop(), `${news}\n${rest}`);
  });

  // So a turn always ends, also for an agent that goes from one failure to another and back.
  it('is not said again when it comes back while another one stays', async () => {
    const stop = session();
    failOn('scripts/half-done.mjs:4', 'scripts/new.mjs:1');
    await stop();
    failOn('scripts/half-done.mjs:4');
    assert.equal(await stop(), null);
    failOn('scripts/half-done.mjs:4', 'scripts/new.mjs:1');
    assert.equal(await stop(), null);
  });

  it('is said again when it comes back after the check has passed', async () => {
    const stop = session();
    failOn('scripts/new.mjs:1');
    await stop();
    failOn();
    assert.equal(await stop(), null);
    failOn('scripts/new.mjs:1');
    assert.equal(await stop(), report());
  });

  it('is said again when it comes back after its mend was committed', async () => {
    const stop = session();
    failOn('scripts/new.mjs:1');
    await stop();
    failOn();
    assert.equal(await stop(commitsAll), null);
    failOn('scripts/new.mjs:1');
    assert.equal(await stop(), report());
  });

  it('is said again when it comes back after it was taken back', async () => {
    const stop = session();
    const writes = (text) => () => write('scripts/another.mjs', text);
    failOn();
    await stop(writes('good'));
    for (const _ of [1, 2]) {
      failOn('scripts/another.mjs:1');
      assert.equal(await stop(writes('bad')), report());
      failOn();
      assert.equal(await stop(writes('good')), null);
    }
  });

  for (const [script, file] of Object.entries(LAYOUTS))
    it(`is said again after its mend was committed, by ${script}`, async () => {
      const stop = session();
      failOn();
      const misplaces = () => {
        write(file, `${++edits}`);
        write('MISPLACED');
      };
      assert.equal(await stop(misplaces), '1 problem');
      rmSync(join(root, 'MISPLACED'));
      assert.equal(await stop(commitsAll), null);
      assert.equal(await stop(misplaces), '1 problem');
      rmSync(join(root, 'MISPLACED'));
    });

  // It is somebody else's on the same branch, say, or waits for an answer.
  it('is not said again when it was committed as it is', async () => {
    const stop = session();
    failOn('scripts/new.mjs:1');
    await stop();
    assert.equal(await stop(commitsAll), null);
    assert.equal(await stop(), null);
  });

  it('is said where the check ends without a word, as one that was killed does', async () => {
    write('REPORT', ' ');
    assert.equal(await session()(), 'It ended without a word.');
  });

  it('is not looked for again in files that did not change since', async () => {
    const memory = join(root, 'node_modules/unchanged');
    failOn('scripts/new.mjs:1');
    await check(root, memory);
    const runs = readFileSync(join(root, 'runs.log'), 'utf8');
    assert.equal(await check(root, memory), null);
    assert.equal(readFileSync(join(root, 'runs.log'), 'utf8'), runs);
  });
});
