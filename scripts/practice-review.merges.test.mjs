/**
 * What the review step does not show as the author's: the work of others that
 * the branch took in, before the review or since, however it came in.
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  ASKED,
  CLAIMS,
  checkout,
  code,
  FOUND,
  HOSTS,
  run,
} from './practice-review/review-harness.mjs';

describe('the review of a branch that took in the work of others', () => {
  const [OLD, OLDER] = ['apps/web/src/old.ts', 'apps/web/src/older.ts'];
  const { root, git, write, commit, review, brief } = checkout({
    ...ASKED,
    [HOSTS]: code(3),
    [OLD]: code(40, 'old'),
    [OLDER]: code(40, 'older'),
    'scripts/practices/old.mjs': '',
    'scripts/practices/old.ledger.json': '{\n  "a.ts": 3\n}\n',
  });
  const again = () => review('--again');
  /** What the reader sees who runs the command of the brief. */
  const theFixes = () => run(/## Since\n\n`([^`]+)` shows it: /.exec(brief('the-fixes'))[1]);

  /** Adds this to another branch and merges it into the one under review. */
  const mergeOf = (branch, files) => {
    const own = git('branch', '--show-current').trim();
    git('checkout', '-q', branch);
    for (const [path, text] of Object.entries(files)) write(path, text);
    commit('theirs', ...Object.keys(files));
    if (branch === 'main') git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', own);
    git('merge', '-q', '-m', 'merge', branch);
  };

  it('leaves out what a merge of main brought in', () => {
    const MINE = 'apps/web/src/routes/[id].tsx';
    const DROPPED = 'apps/web/src/routes/dropped.tsx';
    const ADDED = 'apps/web/src/routes/added.tsx';
    write(HOSTS, `export const mine = 1;\n${code(3)}`);
    for (const path of [MINE, DROPPED]) write(path, code(1));
    commit('so far', '.');
    review('--task', 'x');
    write(FOUND, '- one: fixed\n');
    write(MINE, code(6));
    write(ADDED, code(2, 'added'));
    write('apps/api/src/hosts/hosts.gen.ts', code(50));
    rmSync(join(root, DROPPED));
    commit('a fix', '.');
    mergeOf('main', {
      [HOSTS]: `${code(3)}\n\n${code(40, 'theirs')}`,
      'apps/web/src/routes/i.tsx': code(40, 'theirs'),
    });
    assert.match(review('--record', 'fixed').said, /^Recorded for .* review was: x\n$/);
    assert.match(again().said, /^3 files and 7 added lines since the review\./);
    assert.match(brief('the-fixes'), /took in newer work of others since.*Both copies have it/);
    assert.deepEqual(
      theFixes().match(/^diff --git a\/\S+/gm),
      [MINE, ADDED, DROPPED].map((path) => `diff --git a/${path}`),
    );
    // Whoever looks once more has the merge in the copy that was read last.
    again();
    assert.match(brief('the-fixes'), /shows the change: 3 files and 9 added lines/);
  });

  // Regression: once `main` was merged, all three hundred lines of a file that a fix had moved were new.
  it('shows a file that a fix moved as moved, with the lines it gained', () => {
    const [LONG, MOVED] = ['apps/web/src/long.ts', 'apps/web/src/moved.ts'];
    write(LONG, code(50));
    commit('long', 'apps');
    review('--task', 'x');
    write(FOUND, '- one: fixed\n');
    git('mv', LONG, MOVED);
    write(MOVED, `${code(50)}export const last = 1;\n`);
    commit('a fix', 'apps');
    const seesTheMove = () => {
      assert.match(again().said, /^1 file and 1 added line since the review\./);
      assert.deepEqual(theFixes().match(/^(\+(?!\+)|rename to ).*/gm), [
        `rename to ${MOVED}`,
        '+export const last = 1;',
      ]);
    };
    seesTheMove();
    mergeOf('main', { 'apps/web/src/theirs.ts': code(40) });
    seesTheMove();
  });

  it('shows how its author put together what did not fit with the work of others, a ledger too', () => {
    const LEDGER = 'scripts/practices/old.ledger.json';
    const change = (says, count) => {
      write(HOSTS, `export const says = '${says}';\n${code(3)}`);
      write(LEDGER, `{\n  "a.ts": ${count}\n}\n`);
      commit(says, HOSTS, LEDGER);
    };
    git('checkout', '-q', '-b', 'late', 'main');
    change('mine', 2);
    review('--task', 'x');
    write(FOUND, '- one: fixed\n');
    git('checkout', '-q', 'main');
    change('theirs', 1);
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', 'late');
    assert.throws(() => git('merge', 'main'), { stdout: /CONFLICT/ });
    change('both', 2);
    // Regression: whoever takes one side of the two adds no line, and it was recorded without a word.
    const { said } = review('--record', 'main merged in');
    assert.match(said, /^Recorded for /);
    assert.ok(
      said.endsWith(` only you have read how they were put together: ${HOSTS}, ${LEDGER}\n`),
    );
    assert.match(again().said, /^2 files and 1 added line since the review\./);
    assert.match(brief('the-fixes'), /the first has both sides between conflict marks\./);
    assert.doesNotMatch(review('--record', 'read').said, /put together/);
    assert.deepEqual(
      theFixes()
        .match(/^[+-](?![+-]).*/gm)
        .map((line) => line.replace(/ \w{40}$/, '')),
      [
        '-<<<<<<<',
        "-export const says = 'mine';",
        '-=======',
        "-export const says = 'theirs';",
        '->>>>>>>',
        "+export const says = 'both';",
        '-<<<<<<<',
        '-=======',
        '-  "a.ts": 1',
        '->>>>>>>',
      ],
    );
  });

  it('does not count as taken out by a fix what its author left out of a conflict, or had taken out before', () => {
    const says = (who, count) => write(CLAIMS, `// ${who}\n${code(count, who)}`);
    git('checkout', '-q', '-f', '-b', 'later', 'main');
    says('mine', 40);
    rmSync(join(root, OLDER));
    review('--task', 'x');
    rmSync(join(root, OLD));
    review('--task', 'x', '--base', 'refs/practice-review/later');
    commit('mine', 'apps');
    git('checkout', '-q', 'main');
    says('theirs', 40);
    write(OLD, code(41, 'old'));
    write(OLDER, code(41, 'older'));
    commit('theirs', 'apps');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', 'later');
    // Git leaves the old ones there, since `main` has edited them.
    assert.throws(() => git('merge', 'main'), { stdout: /CONFLICT/ });
    says('mine', 41);
    for (const path of [OLD, OLDER]) rmSync(join(root, path));
    commit('merge', 'apps');
    const { said } = review('--record', 'main merged in');
    assert.match(said, new RegExp(`^Recorded for .* put together: ${CLAIMS}\n$`, 's'));
    git('checkout', '-q', 'main');
    git('rm', '-q', CLAIMS);
    git('commit', '-q', '-m', 'taken out');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  });

  it('keeps to the commit or the branch that the review was started from', () => {
    git('checkout', '-q', 'feature');
    write(CLAIMS, code(121));
    review('--task', 'x', '--base', 'HEAD');
    write(FOUND, '- one: fixed\n');
    write(CLAIMS, code(125));
    commit('a fix', '.');
    assert.match(again().said, /^1 file and 4 added lines since the review\./);
    assert.doesNotMatch(brief('the-fixes'), /newer work of others/);

    git('branch', 'lower');
    write(CLAIMS, code(126));
    review('--task', 'x', '--base', 'lower');
    write(FOUND, '- one: fixed\n');
    write(CLAIMS, code(128));
    commit('a fix', '.');
    mergeOf('lower', { 'apps/web/src/lower.ts': code(40) });
    assert.match(again().said, /^1 file and 2 added lines since the review\./);
    assert.match(brief('the-fixes'), /newer work of others/);

    // Merged from the remote, while the one here is behind.
    git('update-ref', 'refs/remotes/origin/lower', 'lower');
    git('branch', '-q', '-f', 'lower', 'lower~1');
    assert.match(again().said, /^1 file and 2 added lines since the review\./);

    // With that branch gone, and not in `main`, nobody can tell its files from this one's.
    for (const ref of ['refs/heads/lower', 'refs/remotes/origin/lower'])
      git('update-ref', '-d', ref);
    assert.match(again().said, /^2 files and 42 added lines since the review\./);
  });

  // Regression: the branch below was merged, and what `main` had besides was this one's when it took it in.
  it('leaves out what came from main too when it was started from another branch', () => {
    const merges = { named: ['--no-ff', '--no-commit'], given: ['--squash'] };
    for (const [how, merge] of Object.entries(merges)) {
      const [below, above] = [`below-${how}`, `above-${how}`];
      git('checkout', '-q', '-f', '-b', below, 'main');
      write(`apps/web/src/${below}.ts`, code(5));
      commit(below, 'apps');
      git('checkout', '-q', '-b', above);
      write(CLAIMS, code(50));
      commit(above, 'apps');
      const base = how === 'named' ? below : git('rev-parse', below).trim();
      review('--task', 'x', '--base', base);
      write(FOUND, '- one: fixed\n');
      write(CLAIMS, code(52));
      commit('a fix', 'apps');

      git('checkout', '-q', 'main');
      git('merge', '-q', ...merge, below);
      git('commit', '-q', '-m', 'merged');
      git('checkout', '-q', above);
      mergeOf('main', { [`apps/web/src/theirs-${how}.ts`]: code(40) });
      assert.match(again().said, /^1 file and 2 added lines since the review\./, how);
      assert.match(brief('the-fixes'), /shows the change: 1 file and 52 added lines/, how);
      // Regression: a review that started then read what `main` had besides as this one's.
      const { said } = review('--task', 'x', '--base', base);
      assert.match(said, /^1 file and 52 added lines since /, how);
      // Where neither has all of the other, the review starts from a commit that no branch has.
      git('gc', '-q', '--prune=now');
      // `main` has all that the review did not read, so the record says nothing of it.
      assert.match(
        review('--record', 'fixed').said,
        /^Recorded for 1 changed file .* in \.practices\/reviewed\.json\. The task /,
        how,
      );
    }
  });

  // Regression: the copy of the branch below that was not named was never looked at, nor was the older
  // of the two once each had work of its own.
  it('leaves out what either copy of the branch below had before a review started, whichever is named', () => {
    const REMOTE = 'refs/remotes/origin/beneath';
    git('checkout', '-q', '-f', '-b', 'beneath', 'main');
    git('update-ref', REMOTE, 'beneath');
    git('checkout', '-q', '-b', 'atop');
    write(CLAIMS, code(50));
    commit('atop', 'apps');
    const isAlone = () => {
      for (const base of ['beneath', 'origin/beneath'])
        assert.match(
          review('--task', 'x', '--base', base).said,
          /^1 file and 50 added lines since /,
          base,
        );
    };
    // Not pushed yet.
    mergeOf('beneath', { 'apps/web/src/beneath.ts': code(40) });
    isAlone();
    git('checkout', '-q', '-b', 'theirs-of-it', REMOTE);
    git('checkout', '-q', 'atop');
    mergeOf('theirs-of-it', { 'apps/web/src/theirs-of-it.ts': code(40) });
    git('update-ref', REMOTE, 'theirs-of-it');
    isAlone();
  });

  // Regression: git named main's commit alone as the one in common, and the branch below was this one's
  // work. Once that was mended, the review of the upper one answered on the one below.
  it('leaves out the branch below where each of the two has merged main', (t) => {
    git('checkout', '-q', '-f', '-b', 'merged-too', 'main');
    write('apps/web/src/merged-too.ts', code(5));
    commit('merged-too', 'apps');
    git('checkout', '-q', '-b', 'above-it');
    write(CLAIMS, code(50));
    commit('above-it', 'apps');
    // Git names the latest first.
    process.env.GIT_COMMITTER_DATE = new Date(Date.now() + 60_000).toISOString();
    t.after(() => {
      process.env.GIT_COMMITTER_DATE = '';
    });
    mergeOf('main', { 'apps/web/src/for-both.ts': code(40) });
    git('checkout', '-q', 'merged-too');
    git('merge', '-q', '-m', 'merge', 'main');
    git('checkout', '-q', 'above-it');
    assert.match(
      review('--task', 'x', '--base', 'merged-too').said,
      /^1 file and 50 added lines since /,
    );
    git('checkout', '-q', 'merged-too');
    git('merge', '-q', '-m', 'merge', 'above-it');
    assert.match(
      review('--record', 'fixed', '--started-on', 'above-it').said,
      /the review of `above-it` left out work that this branch had by then\./,
    );
  });

  it('counts what a fix takes out of the branch below, until that one has taken it out too', () => {
    const OF_BELOW = 'apps/web/src/of-below.ts';
    git('checkout', '-q', '-f', '-b', 'thinned', 'main');
    write(OF_BELOW, code(60, 'below'));
    commit('thinned', 'apps');
    git('checkout', '-q', '-b', 'on-top');
    write(CLAIMS, code(50));
    commit('on top', 'apps');
    review('--task', 'x', '--base', 'thinned');
    rmSync(join(root, OF_BELOW));
    commit('a fix', 'apps');
    assert.match(review('--record', 'fixed').said, /has read 60 lines of code /);
    git('checkout', '-q', 'thinned');
    git('rm', '-q', OF_BELOW);
    git('commit', '-q', '-m', 'thinner');
    git('checkout', '-q', 'on-top');
    assert.match(review('--record', 'fixed').said, /^Recorded for 1 changed file /);
  });

  it('leaves out what the branch below has made of what came from main', () => {
    const BOTH = 'apps/web/src/both.ts';
    git('checkout', '-q', '-f', '-b', 'under', 'main');
    git('checkout', '-q', '-b', 'over');
    write(CLAIMS, code(50));
    commit('over', 'apps');
    review('--task', 'x', '--base', 'under');
    write(FOUND, '- one: fixed\n');
    write(CLAIMS, code(52));
    commit('a fix', 'apps');
    git('checkout', '-q', 'under');
    mergeOf('main', { [BOTH]: code(40, 'theirs') });
    git('checkout', '-q', 'over');
    mergeOf('under', { [BOTH]: code(40, 'under') });
    assert.match(again().said, /^1 file and 2 added lines since the review\./);
  });

  // Regression: until its commit, all that a merge brought in was the author's.
  it('leaves out what a merge brings in that is not committed yet', () => {
    const [OURS, BOTH] = ['apps/web/src/ours.ts', 'apps/web/src/by-both.ts'];
    git('checkout', '-q', '-f', '-b', 'merging', 'main');
    write(OURS, code(50));
    write(BOTH, code(1, 'mine'));
    commit('merging', 'apps');
    review('--task', 'x');
    write(FOUND, '- one: fixed\n');
    write(OURS, code(52));
    commit('a fix', 'apps');
    git('checkout', '-q', 'main');
    write(BOTH, code(1, 'theirs'));
    write('apps/web/src/brought-in.ts', code(40));
    commit('theirs', 'apps');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', 'merging');
    assert.throws(() => git('merge', 'main'), { stdout: /CONFLICT/ });
    write(BOTH, code(1, 'together'));
    git('add', BOTH);
    assert.match(review('--record', 'fixed').said, /^Recorded for 2 changed files /);
    assert.match(again().said, /^2 files and 3 added lines since the review\./);
    // One that starts now has read how the two were put together.
    review('--task', 'x');
    assert.match(brief(), /shows the change: 2 files and 53 added lines/);
    write(FOUND, '- one: fixed\n');
    git('commit', '-q', '-m', 'merge');
    assert.match(again().said, /^Nothing that a person wrote has changed since the review/);
  });

  /**
   * A checkout whose branch was cut from another, reviewed and fixed, and then pulled from a server
   * that had newer work of others on that other branch, and had merged it in.
   */
  const pulledWithTheirsOn = (below) => {
    const here = checkout(ASKED);
    if (below !== 'main') here.git('branch', below);
    here.write(CLAIMS, code(40));
    here.commit('mine', 'apps');
    here.review('--task', 'x', ...(below === 'main' ? [] : ['--base', below]));
    here.write(FOUND, '- one: fixed\n');
    here.write(CLAIMS, code(41));
    here.commit('a fix', 'apps');

    const server = '.git/server';
    const onServer = (...args) => here.git('-C', server, ...args);
    here.git('clone', '-q', '--bare', '.', `${server}.git`);
    here.git('clone', '-q', '-b', below, `${server}.git`, server);
    here.write(`${server}/apps/web/src/theirs.ts`, code(40));
    onServer('add', 'apps');
    onServer('commit', '-q', '-m', 'theirs');
    onServer('checkout', '-q', 'feature');
    onServer('merge', '-q', '-m', 'merge', below);
    onServer('push', '-q', 'origin', below, 'feature');
    here.git('remote', 'add', 'origin', `${server}.git`);
    here.git('pull', '-q', 'origin', 'feature');
    return here;
  };

  // Regression: a branch of the server is as old here as its last fetch, and what it had merged since was the author's.
  it('leaves out what the server merged from the branch below', () => {
    const here = pulledWithTheirsOn('lower');
    assert.match(here.review('--record', 'fixed').said, /^Recorded for /);
    here.git('update-ref', '-d', 'refs/remotes/origin/lower');
    assert.match(here.review('--again').said, /^1 file and 1 added line since the review\./);
    for (const base of ['lower', 'origin/lower']) {
      here.git('update-ref', 'refs/remotes/origin/lower', 'lower');
      assert.match(
        here.review('--task', 'x', '--base', base).said,
        /^1 file and 41 added lines since /,
        base,
      );
    }
  });

  it('leaves out what the server merged from main, also right after main was fetched', () => {
    const here = pulledWithTheirsOn('main');
    const asOfOld = here.git('rev-parse', 'origin/main').trim();
    for (const [args, said] of [
      [['--again'], /^1 file and 1 added line since the review\./],
      [['--record', 'fixed'], /^Recorded for 1 changed file /],
      [['--skip', 'a revert'], /^Recorded for 1 changed file /],
      [['--task', 'x'], /^1 file and 41 added lines since main\./],
    ]) {
      here.git('update-ref', 'refs/remotes/origin/main', asOfOld);
      assert.match(here.review(...args).said, said, args[0]);
    }
  });
});
