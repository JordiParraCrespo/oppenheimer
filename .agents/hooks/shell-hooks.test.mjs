// The shell hooks, run as Claude Code runs them, on throwaway repositories:
// the architecture check cruises only the packages that changed and blocks on
// a violation, the formatter warns once when Biome is missing, and the
// session-start install is a no-op when node_modules matches the lockfile. Then
// that `.claude/settings.json` starts each hook. The last block is hooks and
// scripts that ask `is-main.mjs` whether they were started, through a link to their
// checkout. The checks built on `Check` ask it in one place, and `dependency-map.mjs`
// is there for them all; `scripts/checks/repo/practices.mjs` has the case in its own test.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { registered, startedFor } from './settings-harness.mjs';

const HOOKS = dirname(fileURLToPath(import.meta.url));

function repo(prefix) {
  // The real path: macOS's tmpdir is a symlink (/var -> /private/var), and the
  // hooks report where they ran as git resolves it.
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: root,
      encoding: 'utf8',
    });
  const write = (path, body = 'x', mode) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
    if (mode) chmodSync(join(root, path), mode);
  };
  git('init', '-q', '-b', 'main');
  return { root, git, write };
}

function run(root, hook, input = {}, env = {}) {
  const result = spawnSync(join(HOOKS, hook), {
    cwd: root,
    env: { ...process.env, ...env },
    input: JSON.stringify(input),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim() ? JSON.parse(result.stdout) : null;
}

describe('arch-check.sh', () => {
  const { root, git, write } = repo('arch-check-');
  after(() => rmSync(root, { recursive: true, force: true }));
  // A depcruise that records where it ran and how, and fails on each line of a `VIOLATION` file.
  // Below each it prints a path, as for a cycle. Only its long report has the comment of the rule.
  write(
    'node_modules/.bin/depcruise',
    `#!/bin/sh
echo "$PWD $*" >> "$CRUISED"
[ -f src/VIOLATION ] || exit 0
echo
while read -r what; do
  echo "  error no-way: $what"
  echo '      src/index.ts'
  case "$*" in *'--output-type err-long'*) echo '    Go another way.' ;; esac
done < src/VIOLATION
exit 1
`,
    0o755,
  );
  // A turbo that builds one package. While there is a `BROKEN` file it fails instead, with an id
  // that no other run of it has.
  write(
    'node_modules/.bin/pnpm',
    `#!/bin/sh
echo "$PWD/turbo $*" >> "$CRUISED"
[ -f BROKEN ] || exec mkdir -p packages/needed/dist
printf '@x/needed:build: cache miss, executing %016x\\n' $$
exit 1
`,
    0o755,
  );
  const packages = ['apps/api', 'packages/lib'];
  for (const pkg of packages) {
    write(`${pkg}/package.json`, '{}');
    write(`${pkg}/.dependency-cruiser.cjs`, '');
    write(`${pkg}/src/index.ts`);
  }
  write('.gitignore', 'node_modules\ndist\nBROKEN\n*.log\n');
  git('add', '.gitignore', ...packages);
  git('commit', '-q', '-m', 'init');
  const cruised = join(root, 'cruised.log');
  const stop = (input = {}, TMPDIR = join(root, 'node_modules')) => {
    rmSync(cruised, { force: true });
    const verdict = run(
      root,
      'arch-check.sh',
      { session_id: 'one', ...input },
      { CRUISED: cruised, TMPDIR, PATH: `${join(root, 'node_modules/.bin')}:${process.env.PATH}` },
    );
    const where = [...runs().matchAll(/^(\S+)/gm)].map(([dir]) => dir.slice(root.length + 1));
    return { verdict, where: where.sort() };
  };
  const runs = () => (existsSync(cruised) ? readFileSync(cruised, 'utf8') : '');

  it('does nothing on a clean tree, also where it can note nothing', () => {
    assert.deepEqual(stop(), { verdict: null, where: [] });
    assert.deepEqual(stop({}, join(root, 'no-such-folder')), { verdict: null, where: [] });
  });

  it('cruises only the package that changed', () => {
    write('apps/api/src/index.ts', 'y');
    assert.deepEqual(stop(), { verdict: null, where: ['apps/api'] });
  });

  it('does not cruise a package again until its changes do', () => {
    assert.deepEqual(stop().where, []);
  });

  it('cruises again when an untracked file moves, though its content does not change', () => {
    write('apps/api/src/adapters/new.ts', 'same');
    assert.deepEqual(stop().where, ['apps/api']);
    rmSync(join(root, 'apps/api/src/adapters'), { recursive: true });
    write('apps/api/src/domain/new.ts', 'same');
    assert.deepEqual(stop().where, ['apps/api']);
  });

  it('leaves the API alone when only another package changed', () => {
    write('packages/lib/src/index.ts', 'y');
    assert.deepEqual(stop().where, ['packages/lib']);
  });

  it('finds a package by its depcruise config, with no list to update', () => {
    write('packages/new/package.json', '{}');
    write('packages/new/.dependency-cruiser.cjs', '');
    write('packages/new/src/index.ts');
    assert.deepEqual(stop().where, ['packages/new']);
  });

  // The phone app is one without a `src/`.
  it('cruises the folders that the `arch` script of the package names', () => {
    const arch = 'depcruise app features --config .dependency-cruiser.cjs --output-type err-long';
    write('apps/phone/package.json', JSON.stringify({ scripts: { arch } }));
    write('apps/phone/.dependency-cruiser.cjs', '');
    write('apps/phone/app/index.tsx');
    assert.deepEqual(stop().where, ['apps/phone']);
    assert.match(runs(), /apps\/phone app features --config /);
  });

  // Regression: a check that broke was silent, as if it had passed.
  it('says so when the check itself breaks', () => {
    write('packages/new/package.json', 'half a file');
    write('packages/new/src/index.ts', 'y');
    assert.match(stop().verdict?.systemMessage ?? '', /check broke.*was not checked/);
    write('packages/new/package.json', '{}');
    assert.deepEqual(stop(), { verdict: null, where: ['packages/new'] });
  });

  it('blocks the stop on a violation, naming the package and what the rule says to do', () => {
    write('apps/api/src/VIOLATION', 'one\n');
    const { verdict, where } = stop();
    assert.deepEqual(where, ['apps/api']);
    assert.equal(verdict?.decision, 'block');
    assert.match(verdict.reason, /apps\/api\n {2}error no-way: one\n.*\n {4}Go another way\.$/);
  });

  it('says it once to a session, and cruises the package again only when its changes do', () => {
    assert.deepEqual(stop(), { verdict: null, where: [] });
    write('apps/api/src/index.ts', 'z');
    assert.deepEqual(stop(), { verdict: null, where: ['apps/api'] });
    assert.equal(stop({ session_id: 'another' }).verdict?.decision, 'block');
  });

  it('says the next one after the one before was mended and committed, or taken back', () => {
    const breach = join(root, 'apps/api/src/VIOLATION');
    rmSync(breach);
    git('add', '.');
    git('commit', '-q', '-m', 'mended');
    for (const mended of ['committed', 'taken back']) {
      rmSync(breach, { force: true });
      assert.deepEqual(stop(), { verdict: null, where: ['apps/api'] }, mended);
      assert.deepEqual(stop(), { verdict: null, where: [] }, mended);
      write('apps/api/src/VIOLATION', 'one\n');
      assert.equal(stop().verdict?.decision, 'block', mended);
    }
  });

  it('says what to do instead once, and nothing again when the first breach is mended', () => {
    write('apps/api/src/VIOLATION', 'one\ntwo\nthree\n');
    const told = stop().verdict?.reason ?? '';
    const breach = (name) => `  error no-way: ${name}\n      src/index.ts`;
    const all = ['apps/api', breach('one'), '    Go another way.', breach('two'), breach('three')];
    assert.ok(told.endsWith(all.join('\n')), told);
    write('apps/api/src/VIOLATION', 'two\nthree\n');
    assert.deepEqual(stop(), { verdict: null, where: ['apps/api'] });
  });

  // A reply from the console arrives as the block of a Stop hook, and so the turn that answers it
  // ends with this flag.
  it('looks at a turn that a hook has held before', () => {
    write('packages/lib/src/VIOLATION', 'one\n');
    const { verdict } = stop({ stop_hook_active: true });
    assert.match(verdict?.reason ?? '', /packages\/lib\n {2}error no-way/);
    assert.doesNotMatch(verdict.reason, /apps\/api/, 'the session knows of that one');
    assert.deepEqual(stop({ stop_hook_active: true }), { verdict: null, where: [] });
  });

  it('holds nobody when it cannot note what it said', () => {
    const { verdict } = stop({ session_id: 'two' }, join(root, 'no-such-folder'));
    assert.deepEqual(Object.keys(verdict), ['systemMessage']);
  });

  it('says all of it to whoever starts the check by hand', () => {
    for (const _ of [1, 2]) {
      const script = join(HOOKS, 'arch-check.mjs');
      const { stdout } = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' });
      assert.match(stdout, /apps\/api[\s\S]*packages\/lib/);
    }
  });

  describe('where what a package needs was never built', () => {
    const waiting = ['packages/one', 'packages/two'];
    const breach = (pkg) => join(root, pkg, 'src/VIOLATION');
    const removeBuild = () => rmSync(join(root, 'packages/needed/dist'), { recursive: true });
    const commits = () => {
      git('add', '.');
      git('commit', '-q', '-m', 'work');
    };
    before(() => {
      for (const pkg of packages) rmSync(breach(pkg), { force: true });
      write('packages/needed/package.json', '{"scripts":{"build":"tsc"},"main":"dist/index.js"}');
      for (const pkg of waiting) {
        const dependencies = { '@x/needed': 'workspace:*' };
        const manifest = { name: pkg.replace('packages', '@x'), dependencies };
        write(`${pkg}/package.json`, JSON.stringify(manifest));
        write(`${pkg}/.dependency-cruiser.cjs`, '');
        mkdirSync(join(root, pkg, 'node_modules/@x'), { recursive: true });
        symlinkSync(join(root, 'packages/needed'), join(root, pkg, 'node_modules/@x/needed'));
      }
      commits();
      stop();
    });

    it('says once that the build fails, and builds again on a new state', () => {
      write('BROKEN');
      write('packages/one/src/index.ts');
      const { verdict, where } = stop();
      assert.match(verdict?.reason ?? '', /\n\npnpm turbo run build\n@x\/needed:build: [^\n]+$/);
      assert.deepEqual(where, ['turbo']);
      assert.deepEqual(stop(), { verdict: null, where: [] });
      write('packages/two/src/index.ts');
      assert.deepEqual(stop(), { verdict: null, where: ['turbo'] });
      commits();
      assert.deepEqual(stop(), { verdict: null, where: ['turbo'] });
      assert.match(runs(), /turbo run build .*--filter=@x\/one\^\.\.\. --filter=@x\/two\^\.\.\.\n/);
    });

    it('cruises what waited once somebody has built it, with nothing else changed', () => {
      write('packages/needed/dist/index.js');
      assert.deepEqual(stop(), { verdict: null, where: ['packages/one', 'packages/two'] });
      removeBuild();
    });

    // Regression: turbo cruised them itself, in its own words and under one name for all of them.
    it('cruises each like any other after the build', () => {
      rmSync(join(root, 'BROKEN'));
      write('packages/one/src/VIOLATION', 'one\n');
      write('packages/two/src/index.ts', 'y');
      const { verdict, where } = stop();
      assert.deepEqual(where, ['packages/one', 'packages/two', 'turbo']);
      assert.match(verdict?.reason ?? '', /\n\npackages\/one\n {2}error no-way: one\n/);
      assert.doesNotMatch(verdict.reason, /two|turbo/);
    });

    it('says what failed then once, and again when it is back after a committed mend', () => {
      removeBuild();
      assert.deepEqual(stop(), { verdict: null, where: [] });
      write('packages/one/src/index.ts', 'y');
      assert.deepEqual(stop(), { verdict: null, where: ['packages/one', 'turbo'] });
      commits();
      assert.deepEqual(stop(), { verdict: null, where: ['packages/one'] });
      rmSync(breach('packages/one'));
      commits();
      assert.deepEqual(stop(), { verdict: null, where: ['packages/one'] });
      write('packages/one/src/VIOLATION', 'one\n');
      assert.equal(stop().verdict?.decision, 'block');
    });
  });
});

describe('format-on-edit.sh', () => {
  const { root, write } = repo('format-on-edit-');
  after(() => rmSync(root, { recursive: true, force: true }));
  write('a.ts', 'const   a=1');
  const edit = (session) =>
    run(root, 'format-on-edit.sh', { session_id: session, tool_input: { file_path: join(root, 'a.ts') } }, {
      CLAUDE_PROJECT_DIR: root,
      TMPDIR: root,
    });

  it('says once per session that Biome is missing, instead of nothing', () => {
    assert.match(edit('one')?.systemMessage ?? '', /Biome is not installed/);
    assert.equal(edit('one'), null);
  });

  it('formats the file with the checkout’s own Biome', () => {
    write('node_modules/.bin/biome', '#!/bin/sh\nfor f; do :; done\necho formatted > "$f"\n', 0o755);
    assert.equal(edit('any'), null);
    assert.equal(readFileSync(join(root, 'a.ts'), 'utf8').trim(), 'formatted');
  });
});

describe('session-start.sh', () => {
  const { root, write } = repo('session-start-');
  after(() => rmSync(root, { recursive: true, force: true }));
  write('pnpm-lock.yaml', 'lockfileVersion: 9.0\n');
  // A pnpm that records each install and makes node_modules.
  write('bin/pnpm', '#!/bin/sh\necho "$@" >> "$INSTALLS"\nmkdir -p node_modules\n', 0o755);
  const installs = join(root, 'installs.log');
  const start = (env = {}) => {
    const result = spawnSync(join(HOOKS, 'session-start.sh'), {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${join(root, 'bin')}:${process.env.PATH}`,
        CLAUDE_PROJECT_DIR: root,
        INSTALLS: installs,
        ...env,
      },
      input: '{"source":"startup"}',
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const count = () => (existsSync(installs) ? readFileSync(installs, 'utf8').trim().split('\n').length : 0);

  it('only says node_modules is missing on a machine of its own', () => {
    assert.match(start({ CLAUDE_CODE_REMOTE: '' }), /node_modules is missing/);
    assert.equal(count(), 0);
  });

  it('installs from the lockfile in a cloud session', () => {
    assert.match(start({ CLAUDE_CODE_REMOTE: 'true' }), /Installed dependencies/);
    assert.equal(readFileSync(installs, 'utf8').trim(), 'install --frozen-lockfile');
  });

  it('does nothing while node_modules matches the lockfile', () => {
    assert.equal(start({ CLAUDE_CODE_REMOTE: 'true' }), '');
    assert.equal(count(), 1);
  });

  it('installs again once the lockfile changes', () => {
    write('pnpm-lock.yaml', 'lockfileVersion: 9.0\nchanged: true\n');
    start({ CLAUDE_CODE_REMOTE: 'true' });
    assert.equal(count(), 2);
  });

  it('never fails the session when the install does', () => {
    write('bin/pnpm', '#!/bin/sh\nexit 1\n', 0o755);
    write('pnpm-lock.yaml', 'lockfileVersion: 9.0\nchanged: again\n');
    assert.match(start({ CLAUDE_CODE_REMOTE: 'true' }), /failed/);
  });

  // Regression: a cloud session whose lockfile already matched returned before
  // the stack was started, so the verification guard asked for a stack nobody
  // had brought up.
  it('starts the local stack in a cloud session, installed or not', () => {
    write('scripts/stack/cloud-warmup.sh', '#!/bin/sh\necho warming\n', 0o755);
    assert.match(start({ CLAUDE_CODE_REMOTE: 'true' }), /warming/);
    write('bin/pnpm', '#!/bin/sh\nmkdir -p node_modules\n', 0o755);
    write('pnpm-lock.yaml', 'lockfileVersion: 9.0\nchanged: once more\n');
    assert.match(start({ CLAUDE_CODE_REMOTE: 'true' }), /Installed dependencies[\s\S]*warming/);
    assert.equal(start({ CLAUDE_CODE_REMOTE: 'true' }), 'warming');
  });

  it('leaves the stack alone on a machine of its own', () => {
    assert.doesNotMatch(start({ CLAUDE_CODE_REMOTE: '' }), /warming/);
  });
});

describe('.claude/settings.json', () => {
  const ROOT = join(HOOKS, '../..');
  // What `verify-guard.mjs` says it needs on a large branch, with a remote that does not answer.
  const LONGEST_CHECK_SECONDS = 15;
  const RULES_FIRST = ['rules-first.mjs'];
  const PUSH_GUARDS = ['screenshot-guard.mjs', 'verify-guard.mjs'];
  const CLOUD_CHAT = 'oppenheimer-cloud-chat.mjs';
  for (const [event, input, files] of [
    ...['startup', 'resume', 'compact', 'fork'].map((source) => [
      'SessionStart',
      { source },
      ['session-start.sh', CLOUD_CHAT, ...RULES_FIRST],
    ]),
    ['UserPromptSubmit', {}, RULES_FIRST],
    ['PreToolUse', { tool_name: 'Write' }, RULES_FIRST],
    ['PreToolUse', { tool_name: 'Edit' }, RULES_FIRST],
    ['PreToolUse', { tool_name: 'Bash' }, ['git-guard.mjs', ...PUSH_GUARDS]],
    ['PreToolUse', { tool_name: 'mcp__github__create_pull_request' }, PUSH_GUARDS],
    ['PostToolUse', { tool_name: 'Write' }, ['format-on-edit.sh']],
    ['PostToolUse', { tool_name: 'Read', tool_input: { file_path: '/w/go.md' } }, RULES_FIRST],
    ['PostToolUse', { tool_name: 'Bash', tool_input: { command: 'cat go.md' } }, RULES_FIRST],
    // What a subagent writes with the shell starts nothing. Other events have to tell of it.
    ['PostToolUse', { tool_name: 'Bash', tool_input: { command: 'node write.mjs' } }, []],
    ['InstructionsLoaded', { load_reason: 'path_glob_match' }, RULES_FIRST],
    ['SubagentStart', { agent_type: 'general-purpose' }, RULES_FIRST],
    ['Stop', {}, ['arch-check.sh', CLOUD_CHAT, ...RULES_FIRST]],
  ])
    it(`starts ${files.join(', ') || 'nothing'} on ${event} ${JSON.stringify(input)}`, () => {
      const started = startedFor({ hook_event_name: event, ...input });
      const names = started.map(({ file }) => basename(file));
      assert.deepEqual(names.sort(), files.toSorted());
    });

  // Regression: `Interrupt` came with 2.1.335. A Claude Code older than that opened each session on
  // a warning that it does not know the event, and the first prompt waited for an answer to it.
  it('names no event that is newer than `InstructionsLoaded`, of 2.1.69', () => {
    const known = [
      'SessionStart',
      'UserPromptSubmit',
      'SubagentStart',
      'PreToolUse',
      'PostToolUse',
      'InstructionsLoaded',
      'Stop',
    ];
    const events = registered.map(({ event }) => event);
    assert.deepEqual(events.filter((event) => !known.includes(event)), []);
  });

  it('names files that are there', () => {
    const files = registered.map(({ file }) => file);
    assert.deepEqual(files.filter((file) => !existsSync(join(ROOT, file))), []);
  });

  it('gives both push guards the time a large branch takes: past it, the push goes ahead', () => {
    const guards = registered.filter(({ file }) => /(screenshot|verify)-guard/.test(file));
    const short = guards.filter(({ timeout }) => timeout <= LONGEST_CHECK_SECONDS);
    assert.deepEqual(short.map(({ event, file }) => `${file} on ${event}`), []);
  });
});

// Regression: on macOS `/tmp` is a link, and in a checkout there each of these did nothing and exited 0.
describe('started through a link to the checkout', () => {
  const { root, git, write } = repo('linked-');
  after(() => rmSync(root, { recursive: true, force: true }));
  write('.gitignore', 'node_modules\n');
  git('add', '.gitignore');
  git('commit', '-q', '-m', 'init');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  write('node_modules/.bin/depcruise', '#!/bin/sh\necho "error no-way: src/a.tsx"; exit 1\n', 0o755);
  const linked = join(root, 'node_modules/linked');
  symlinkSync(join(HOOKS, '../..'), linked);
  // What turns each guard on, and a change that all of them have something to say about.
  for (const path of ['scripts/stack/stack.mjs', 'scripts/stack/screens.mjs']) write(path, '');
  write('.agents/rules/readable-code.md');
  write('apps/web/package.json', '{}');
  write('apps/web/.dependency-cruiser.cjs', '');
  write('apps/web/src/a.tsx');

  /** What a file of the checkout says when it is started by its path through the link. */
  const says = (file, { args = [], input = {} }) => {
    const { stdout, stderr } = spawnSync(
      file.endsWith('.sh') ? 'bash' : process.execPath,
      [join(linked, file), ...args],
      {
        cwd: root,
        env: { ...process.env, CLAUDE_CODE_REMOTE: 'true', TMPDIR: dirname(linked) },
        input: JSON.stringify({ cwd: root, ...input }),
        encoding: 'utf8',
      },
    );
    return stdout + stderr;
  };
  const bash = (command) => ({ input: { tool_name: 'Bash', tool_input: { command } } });
  const newScript = {
    session_id: 'linked',
    hook_event_name: 'PreToolUse',
    tool_name: 'Write',
    tool_input: { file_path: join(root, 'scripts/a.mjs'), content: '1\n2\n3\n4\n' },
  };
  for (const [file, call, said] of [
    ['.agents/hooks/git-guard.mjs', bash('git push --force'), /force/],
    ['.agents/hooks/screenshot-guard.mjs', bash('git push'), /has no screenshots/],
    ['.agents/hooks/verify-guard.mjs', bash('git push'), /not been checked on the local stack/],
    ['.agents/hooks/rules-first.mjs', { input: newScript }, /readable-code\.md/],
    ['.agents/hooks/arch-check.sh', {}, /error no-way/],
    ['scripts/checks/repo/dependency-map.mjs', {}, /dependency.map/i],
    ['scripts/review/practice-review.mjs', { args: ['--no-such-option'] }, /no-such-option/],
    ['scripts/checks/repo/rules-held.mjs', { args: ['no-such-document.md'] }, /is not in the map/],
    ['scripts/review/stale-sentences.mjs', { args: ['--most', 'all'] }, /takes a whole number/],
  ])
    it(`${file} does its work`, () => assert.match(says(file, call), said));
});
