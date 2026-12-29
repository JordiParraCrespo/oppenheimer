/**
 * Whether the review that the review step finds under a name is of the work that is here now. A name
 * is used again, for work in the same files too, and a fix may leave the code in other ones.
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
  lines,
  START,
} from './practice-review/review-harness.mjs';

const IS_OF_OTHER_WORK = /^practice-review: the review that was started here is of other work: /;

describe('the review of this work', () => {
  const { root, git, write, commit, review, reviewed } = checkout({ ...ASKED, [HOSTS]: code(3) });
  const again = () => review('--again');
  const recorded = (...args) => review('--record', 'fixed', ...args);

  // Regression: a layer was counted from `main` and its review from the branch below, so each was refused at once.
  it('is the one of a layer of a stack, small beside those below it and mostly notes', () => {
    git('checkout', '-q', '-b', 'lower', 'main');
    for (const name of ['one', 'two', 'three', 'four']) write(`apps/api/src/${name}.ts`, code(9));
    commit('lower', 'apps');
    git('checkout', '-q', '-b', 'upper');
    write(CLAIMS, code(12, 'claim'));
    for (const name of ['turns', 'limits', 'decisions'])
      write(`product/${name}.md`, 'Ten a day.\n');
    commit('upper', 'apps', 'product');
    review('--task', 'Do the upper.', '--base', 'lower');
    assert.match(recorded().said, /The task of its review was: Do the upper\.\n$/);
  });

  // Regression: a fix that puts the code where it belongs, as a review often asks, made it other work.
  it('is still the one when a fix leaves its code in other files', () => {
    reviewed('moved', code(60, 'claim'));
    const indented = code(60, 'claim')
      .match(/.+\n/g)
      .map((line) => `  ${line}`);
    for (const [at, name] of ['claim.policy', 'claim.mapper', 'claims'].entries())
      write(`apps/api/src/${name}.ts`, indented.slice(20 * at, 20 * (at + 1)).join(''));
    rmSync(join(root, CLAIMS));
    commit('a fix', 'apps');
    assert.match(again().said, /^4 files and 60 added lines since the review\./);
    assert.match(recorded().said, /^Recorded for 3 changed files /);
  });

  it('is still the one when only part of it is left, or far more has come', () => {
    const files = ['one', 'two', 'three', 'four', 'five'].map((name) => `apps/api/src/${name}.ts`);
    git('checkout', '-q', '-f', '-b', 'whole-of-it', 'main');
    for (const [at, file] of files.entries()) write(file, code(20, `of${at}n`));
    commit('all', 'apps');
    review('--task', 'Do it.');
    git('checkout', '-q', '-b', 'part-of-it', 'main');
    git('checkout', '-q', 'whole-of-it', '--', files[0]);
    assert.match(recorded('--started-on', 'whole-of-it').said, /^Recorded for 1 changed file /);
    git('checkout', '-q', '-f', 'whole-of-it');
    write('docs/more.md', code(900, 'more'));
    assert.match(recorded().said, /^Recorded for 5 changed files /);
    git('clean', '-fdq', 'docs');
  });

  it('is of other work once less than a quarter of its lines are left, short ones and those of a tool aside', () => {
    const short = lines(50, (i) => `add(${i});`);
    write('apps/api/src/hosts/hosts.gen.ts', code(50, 'generated'));
    reviewed('rewritten', `${short}${code(40, 'read')}`);
    const left = (count) => write(CLAIMS, `${short}${code(count, 'read')}${code(40, 'rewritten')}`);
    left(10);
    assert.match(recorded().said, /nobody but you has read 40 lines of code/);
    left(9);
    assert.match(recorded().said, IS_OF_OTHER_WORK);
  });

  it('is told by its files when it has fewer than ten lines, which one fix may write anew, or none', () => {
    for (const [count, said] of [
      [9, /^Recorded for 1 changed file /],
      [10, IS_OF_OTHER_WORK],
    ]) {
      reviewed(`of-${count}-lines`, code(count, 'read'));
      write(CLAIMS, code(count, 'rewritten'));
      assert.match(recorded().said, said);
    }
    git('checkout', '-q', '-f', '-b', 'only-deletes', 'main');
    rmSync(join(root, HOSTS));
    review('--task', 'Take it out.');
    assert.match(recorded().said, /^Recorded for 1 changed file /);
    git('checkout', '-q', '--', HOSTS);
    write(CLAIMS, code(9, 'next'));
    assert.match(recorded().said, IS_OF_OTHER_WORK);
    rmSync(join(root, CLAIMS));
  });

  // Regression: a name that was used again had the review of the work before it, and 300 lines were recorded unread.
  it('is not the one of work that had this name before', () => {
    const isOfOtherWork = {
      status: 2,
      said: `practice-review: the review that was started here is of other work: little of what it read is in this change. Its task was: Do more of it.\nStart one for this work: ${START}`,
    };
    const next = () => {
      for (const name of ['one', 'two']) write(`apps/api/src/${name}.ts`, code(40, name));
    };
    reviewed('reused');
    write(CLAIMS, code(60));
    // What follows it is not named to work that has nothing to do with either of the two.
    review('--task', 'Do more of it.', '--base', 'refs/practice-review/reused');
    write(FOUND, '- one: fixed\n');
    write(CLAIMS, code(70));
    again();
    commit('a fix', 'apps');
    git('branch', '-m', 'reused-since');
    git('checkout', '-q', '-b', 'reused', 'main');
    next();
    assert.deepEqual(recorded(), isOfOtherWork);

    git('clean', '-fdq', 'apps');
    git('checkout', '-q', 'reused-since');
    git('branch', '-M', 'reused');
    git('checkout', '-q', '-B', 'reused', 'main');
    next();
    assert.deepEqual([again(), recorded()], [isOfOtherWork, isOfOtherWork]);
    review('--task', 'Do the next.');
    assert.match(recorded().said, /The task of its review was: Do the next\.\n$/);
    git('clean', '-fdq', 'apps');
  });
});

describe('the review of work that is in main by now', () => {
  // Regression: the next task of a session is mostly in the files of the last one, and passed as the same work.
  for (const [start, ...base] of [['main'], ['a branch that is still here', '--base', 'lower']])
    it(`is not the one of the next task in the same files, where it was started from ${start}`, () => {
      const { git, write, commit, review } = checkout(ASKED);
      git('checkout', '-q', '-b', 'lower');
      write(HOSTS, code(40, 'host'));
      commit('lower', 'apps');
      git('checkout', '-q', '-b', 'upper');
      write(CLAIMS, code(40, 'claim'));
      commit('upper', 'apps');
      review('--task', 'Do the upper.', ...base);
      write(FOUND, '- one: fixed\n');
      write(CLAIMS, code(41, 'claim'));
      review('--again');
      commit('a fix', 'apps');

      git('checkout', '-q', 'main');
      for (const branch of ['lower', 'upper']) git('merge', '-q', '--no-ff', '-m', branch, branch);
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      git('checkout', '-q', '-B', 'upper', 'main');
      write(CLAIMS, `${code(41, 'claim')}${code(300, 'next')}`);
      assert.match(review('--record', 'reviewed').said, IS_OF_OTHER_WORK);
    });
});
