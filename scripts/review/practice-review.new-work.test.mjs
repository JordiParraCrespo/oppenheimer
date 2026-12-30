/**
 * What is more than a fix after a review: as much code as a whole review has jobs for, once the second
 * look was taken, or beside a small review. One reader of fixes does not answer for that. It has a
 * review of its own, which the refusal starts where the last reader stopped.
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { ASKED, CLAIMS, checkout, code, HOSTS } from './practice-review/review-harness.mjs';

describe('new work after a review', () => {
  const BILLING = 'apps/api/src/billing/billing.service.ts';
  const OLD = 'apps/api/src/billing/old-billing.service.ts';
  const { root, git, write, commit, review, follow, brief, reviewed } = checkout({
    ...ASKED,
    [HOSTS]: code(3),
    [OLD]: code(80, 'old'),
  });
  const again = () => review('--again');
  const recorded = (...args) => review('--record', 'fixed', ...args);
  const reviewedAnew = (...args) => {
    git('clean', '-fdq', 'apps');
    reviewed(...args);
  };
  /** Holds that an answer is refused as new work, and gives the words of that. */
  const refusalOf = ({ status, said }, count, last) => {
    assert.equal(status, 2, said);
    assert.match(
      said,
      new RegExp(`has read ${count} lines of code that changed after the ${last}\\.`),
    );
    assert.match(said, / --task "<[^>]+>" --base \w{7,}\n$/);
    return said;
  };

  // Regression: after one second look a thousand lines were recorded, and nobody had read them.
  it('is not recorded after the second look, and is once it had the review that the refusal names', () => {
    // The review has read more than what comes after the second look.
    reviewedAnew('claims', code(100));
    write(CLAIMS, code(101));
    again();
    write(BILLING, code(79, 'bill'));
    assert.match(recorded().said, /^Recorded for 2 changed files /);
    write(BILLING, code(80, 'bill'));
    refusalOf(again(), 80, 'second look');
    const refusal = refusalOf(recorded(), 80, 'second look');
    // The fix was read, and is not committed yet.
    assert.match(
      follow(refusal, 'Bill it.'),
      /^1 file and 80 added lines since \w+\.\n(.*\n)?1 question for 1 reviewer\./,
    );
    assert.match(brief(), /^> Bill it\.$/m);
    assert.match(
      recorded().said,
      /^Recorded for 2 changed files .* The task of its review was: Bill it\.\n$/,
    );
  });

  // Regression: twelve lines were reviewed, and one reader was given 3,360 more as their fixes.
  it('is told from fixes by how much the review itself has read', () => {
    // A note is no code, however long it is. Git does not know this one, and it was read all the same.
    write('docs/claims.md', code(100));
    reviewedAnew('small', code(12));
    write(BILLING, code(79, 'bill'));
    assert.match(recorded().said, /read 79 lines of code .* --again\n$/);
    write(BILLING, code(80, 'bill'));
    const refusal = refusalOf(again(), 80, 'review');
    assert.match(follow(refusal, 'Bill it.'), /^1 file and 80 added lines since /);
    assert.match(recorded().said, /^Recorded for 2 changed files /);

    reviewedAnew('large', code(100));
    write(BILLING, code(100, 'bill'));
    assert.match(recorded().said, /read 100 lines of code .* --again\n$/);
    write(BILLING, code(101, 'bill'));
    refusalOf(recorded(), 101, 'review');

    reviewedAnew('small-and-eighty-indented');
    write(OLD, code(80, 'old').replaceAll('export', '  export'));
    review('--task', 'x');
    write(BILLING, code(81, 'bill'));
    refusalOf(recorded(), 81, 'review');
  });

  // Regression: a service that `main` has was taken out after the review, and it was recorded unread.
  it('may be nothing but lines that are taken out, and has its review all the same', () => {
    reviewedAnew('takes-out');
    rmSync(join(root, OLD));
    const refusal = refusalOf(recorded(), 80, 'review');
    assert.match(
      follow(refusal, 'Bill it anew.'),
      /^1 file and 0 added lines since \w+\.\n(.*\n)?1 question /,
    );
    assert.match(recorded().said, /^Recorded for 2 changed files .*: Bill it anew\.\n$/);
    // As much as that review has read is no new work.
    write(BILLING, code(80, 'bill'));
    assert.match(recorded().said, /read 80 lines of code .* --again\n$/);
    rmSync(join(root, BILLING));
    git('checkout', '-q', '--', OLD);
  });

  // Regression: each of the two was other work, and the whole branch had to be reviewed again.
  it('may be taken out again, or written anew, and what was read before it stays read', () => {
    reviewedAnew('with-a-wish', code(60));
    write(BILLING, code(90, 'bill'));
    write(CLAIMS, code(25));
    follow(refusalOf(recorded(), 90, 'review'), 'Bill it.');
    git('checkout', '-q', '--', CLAIMS);
    assert.match(recorded().said, /^Recorded for /, 'the review before has read these');
    rmSync(join(root, BILLING));
    write('docs/bills.md', 'Nobody is sent one.\n');
    assert.match(recorded().said, /^Recorded for 1 changed file .*: Bill it\.\n$/);
    write(BILLING, code(90, 'anew'));
    const { status, said } = recorded();
    assert.equal(status, 2);
    assert.match(
      said,
      /is of other work: .*Its task was: Bill it\.\nStart one .* --base \w{7,}\n$/s,
    );
    assert.match(follow(said, 'Bill it anew.'), /^2 files and 91 added lines since /);
    assert.match(recorded().said, /^Recorded for 2 changed files .*: Bill it anew\.\n$/);
  });

  it('is the layer of a stack whose author gives the review of the one below', () => {
    reviewedAnew('lower');
    write(CLAIMS, code(41));
    commit('a fix', 'apps');
    again();
    git('checkout', '-q', '-b', 'upper');
    write(BILLING, code(400, 'bill'));
    commit('upper', 'apps');
    const refusal = refusalOf(recorded('--started-on', 'lower'), 400, 'second look');
    assert.match(follow(refusal, 'Do the upper.'), /^1 file and 400 added lines since /);
    assert.match(recorded().said, /^Recorded for 2 changed files .*: Do the upper\.\n$/);
  });

  /** Others go on with a branch, and this one takes it in. */
  const takeIn = (branch, how = ['merge', '-q', '-m', 'merge']) => {
    git('checkout', '-q', branch);
    write(`apps/web/src/${git('rev-parse', '--short', 'HEAD').trim()}.ts`, code(90, 'theirs'));
    commit('theirs', 'apps');
    if (branch === 'main') git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', '-');
    git(...how, branch);
  };

  it('is shown alone, whatever the branch took in since the last reader, and whatever was committed by then', () => {
    git('clean', '-fdq', 'apps');
    git('checkout', '-q', '-f', '-b', 'under', 'main');
    write('apps/web/src/under.ts', code(20));
    commit('under', 'apps');
    git('checkout', '-q', '-b', 'over');
    write(CLAIMS, code(40));
    review('--task', 'Do the over.', '--base', 'under');
    write('.practices/found.md', '- one: fixed\n');
    write(CLAIMS, code(41));
    again();
    commit('over', 'apps');
    for (const branch of ['under', 'main']) takeIn(branch);
    write(BILLING, code(80, 'bill'));
    const isShownAlone = (refusal) =>
      assert.match(follow(refusal, 'Bill it.'), /^1 file and 80 added lines since /);
    isShownAlone(refusalOf(recorded(), 80, 'second look'));
    // The review of its own knows the branch below as the first one did.
    commit('billing', 'apps');
    takeIn('under');
    assert.match(recorded().said, /^Recorded for \d changed files /);

    reviewedAnew('moved-on');
    write(CLAIMS, code(41));
    again();
    commit('a fix', 'apps');
    takeIn('main', ['rebase', '-q']);
    write(BILLING, code(80, 'bill'));
    isShownAlone(refusalOf(recorded(), 80, 'second look'));
  });
});
