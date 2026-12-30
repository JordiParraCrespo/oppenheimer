/**
 * How long the review step keeps the review of a branch, and where: until
 * another has started, on this machine alone, through a `git gc`, and a week
 * longer than its branch.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import {
  ASKED,
  CLAIMS,
  checkout,
  code,
  FOUND,
  HOSTS,
  JOBS,
  noneOn,
} from './practice-review/review-harness.mjs';

describe('the review that is kept', () => {
  const here = checkout({ ...ASKED, [HOSTS]: code(3) });
  const { root, git, write, review, written, brief, reviewed } = here;
  const again = (...args) => review('--again', ...args);
  const recorded = (...args) => review('--record', 'fixed', ...args);

  // Regression: a `--task` that failed had already cleared the last review away, and then all was recorded.
  it('is the last one until another has started', () => {
    const QUESTIONS = 'scripts/practices/questions/api.json';
    reviewed('half-way', code(80));
    write(CLAIMS, code(110));
    assert.equal(review('--task', 'x', '--base', 'no-such-branch').status, 2);
    // The last thing that can fail: the text of a job.
    const [question] = JSON.parse(readFileSync(join(root, QUESTIONS), 'utf8'));
    write(QUESTIONS, JSON.stringify([{ ...question, job: 'slip' }]));
    write(`${JOBS}/slip.md`, '{{chnage}}');
    assert.match(review('--task', 'x').said, /no part for \{\{chnage\}\}/);
    rmSync(join(root, `${JOBS}/slip.md`));
    git('checkout', '-q', '--', QUESTIONS);
    assert.ok(written().includes('api.md') && written().includes('found.md'));
    assert.match(recorded().said, /read 30 lines of code/);
  });

  // Regression: a review of another branch took the reasons for what was declined with it.
  it('leaves the list of its author where the next one does not take it for its own', () => {
    const lists = () =>
      written()
        .filter((name) => name.startsWith('found'))
        .map((name) => readFileSync(join(root, '.practices', name), 'utf8'));
    rmSync(join(root, '.practices'), { recursive: true });
    reviewed('listed');
    const { said } = review('--task', 'x');
    const [, aside] = /found\.md was of another review\. It is in (\S+) now\./.exec(said);
    assert.equal(readFileSync(join(root, aside), 'utf8'), '- one: fixed\n');
    assert.deepEqual(lists(), ['- one: fixed\n']);
    write(FOUND, ' \n');
    assert.doesNotMatch(review('--task', 'x').said, /of another review/);
    assert.deepEqual(lists(), ['- one: fixed\n']);
    write(FOUND, '- two: left\n');
    review('--task', 'x');
    assert.deepEqual(lists(), ['- one: fixed\n', '- two: left\n']);
    // For a week, or there would be one more for every review.
    const longAgo = (Date.now() - 8 * 24 * 60 * 60 * 1000) / 1000;
    utimesSync(join(root, aside), longAgo, longAgo);
    review('--task', 'x');
    assert.deepEqual(lists(), ['- two: left\n']);
  });

  // Regression: the reader of one branch's fixes was given the list of the branch that was reviewed after it.
  it('goes on with the list of its own branch, and with none of another', () => {
    const reviewedAs = (branch) => {
      reviewed(branch, code(80, branch));
      write(FOUND, `- in ${branch}: fixed\n`);
    };
    const fixed = (branch) => {
      git('checkout', '-q', '-f', branch);
      write(CLAIMS, code(120, branch));
      return again();
    };
    const found = () => /## Found\n\n[^>]*(> .*)/.exec(brief('the-fixes'))[1];
    reviewedAs('one');
    reviewedAs('two');
    git('branch', '-q', '-m', 'one', 'first');
    assert.equal(fixed('two').status, 0);
    assert.equal(found(), '> - in two: fixed');

    git('checkout', '-q', '-f', 'first');
    write(CLAIMS, code(120, 'one'));
    assert.equal(again('--started-on', 'one').status, 0);
    assert.equal(found(), '> - in one: fixed');
    assert.equal(fixed('two').status, 0);
    assert.equal(found(), '> - in two: fixed');

    // One that has no list yet is asked for it, whatever the one before had.
    reviewed('three', code(80, 'three'));
    rmSync(join(root, FOUND));
    assert.equal(fixed('two').status, 0);
    assert.match(fixed('three').said, /the reader needs your list/);
  });

  it('is gone when a new one finds nothing to ask', () => {
    reviewed('taken-out');
    rmSync(join(root, CLAIMS));
    assert.match(review('--task', 'Take it out.').said, /needs no review/);
    write(CLAIMS, code(40));
    assert.ok(recorded().said.startsWith(noneOn('on `taken-out`')));
  });

  it('goes when it is a week old and its branch is gone, or in the way of another', () => {
    const REVIEWS = 'refs/practice-review/';
    const kept = () => git('for-each-ref', '--format=%(refname)', REVIEWS).split('\n');
    const old = git('commit-tree', '-m', '{"task":"Do it.","startedAt":0}', 'HEAD^{tree}').trim();
    for (const ref of [`${REVIEWS}long-gone`, `${REVIEWS}main`, 'PRACTICE_REVIEW_HEAD'])
      git('update-ref', ref, old);
    reviewed('gone');
    git('checkout', '-q', 'main');
    git('branch', '-q', '-D', 'gone');
    reviewed('another');
    assert.deepEqual(
      ['gone', 'long-gone', 'main'].filter((name) => kept().includes(`${REVIEWS}${name}`)),
      ['gone', 'main'],
    );
    assert.equal(git('rev-parse', 'PRACTICE_REVIEW_HEAD').trim(), old);

    // Git has no room for `gone/again` beside `gone`, nor for `gone` beside that.
    reviewed('gone/again');
    git('checkout', '-q', 'main');
    git('branch', '-q', '-D', 'gone/again');
    reviewed('gone');
    git('branch', '-m', 'gone/again');
    assert.match(recorded('--started-on', 'gone').said, /^Recorded for /);
  });

  it('stays on the machine when its branch is pushed, or all there is', () => {
    const remote = join(root, '.git/remote.git');
    git('init', '-q', '--bare', remote);
    reviewed('pushed');
    for (const what of ['pushed', '--all', '--tags'])
      git('-c', 'push.negotiate=false', 'push', '-q', remote, what);
    assert.match(git('ls-remote', remote), /refs\/heads\/pushed/);
    assert.doesNotMatch(git('ls-remote', remote), /practice.review/i);
  });

  /** Another worktree of the same repository, with no branch checked out. */
  const anotherWorktree = () => {
    const path = realpathSync(mkdtempSync(join(tmpdir(), 'practice review-')));
    after(() => rmSync(path, { recursive: true, force: true }));
    git('worktree', 'add', '-q', '--detach', path, 'main');
    return path;
  };

  it('is of its worktree alone where it was started with no branch checked out', () => {
    git('checkout', '-q', '-f', '--detach', 'main');
    write(CLAIMS, code(40));
    review('--task', 'Do it here.');
    const script = join(anotherWorktree(), 'scripts/review/practice-review.mjs');
    const { stderr } = spawnSync('node', [script, '--again'], { encoding: 'utf8' });
    assert.ok(stderr.startsWith(noneOn('here, with no branch checked out')), stderr);
    assert.doesNotMatch(stderr, /Do it here/);
  });

  // Regression: git had cleared away what the review read, and a record was refused for that.
  it('is of what was reviewed after a git gc too, in this worktree or in another', () => {
    const elsewhere = anotherWorktree();
    for (const [name, ...start] of [
      ['cleared', '-b', 'cleared', 'main'],
      ['detached', '--detach', 'main'],
    ]) {
      git('checkout', '-q', '-f', ...start);
      write(CLAIMS, code(40, name));
      review('--task', 'x');
      write(FOUND, '- one: fixed\n');
      write(CLAIMS, code(41, name));
      const clear = () => {
        for (const worktree of [root, elsewhere]) git('-C', worktree, 'gc', '-q', '--prune=now');
      };
      clear();
      assert.match(again().said, /^1 file and 1 added line since the review\./);
      // What the review read leads to nothing by now but the note of what was read last.
      write(CLAIMS, code(42, name));
      clear();
      assert.match(again().said, /^1 file and 2 added lines since the review\./);
    }
  });
});
