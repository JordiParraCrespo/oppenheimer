/**
 * Which review the review step goes on with: the one that was started on this
 * branch, and how it is named when the branch has another name by now. Whether it
 * is of this work is in `practice-review.same-work.test.mjs`, how long one is
 * kept in `practice-review.kept.test.mjs`, and which branches of a stack it
 * answers on in `practice-review.layers.test.mjs`.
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
  HOSTS,
  noneOn,
  run,
} from './practice-review/review-harness.mjs';

describe('the review of a branch', () => {
  const here = checkout({ ...ASKED, [HOSTS]: code(3) });
  const { root, git, write, commit, review, brief, reviewed } = here;
  const again = (...args) => review('--again', ...args);
  const recorded = (...args) => review('--record', 'fixed', ...args);
  const OTHERS =
    'If this is work that was reviewed under another name, give the same command again with that name:\n';

  it('is asked for where none was started, on main and with no branch too', () => {
    write(CLAIMS, code(40));
    for (const [start, where] of [
      ['feature', 'on `feature`'],
      ['main', 'on `main`'],
      ['--detach', 'here, with no branch checked out'],
    ]) {
      git('checkout', '-q', start);
      for (const answer of [again(), recorded()])
        assert.deepEqual(answer, { status: 2, said: noneOn(where) });
    }
  });

  // Regression: a review of another branch made the lines of this one unread, and a second look at
  // that one let through what nobody had read in this one.
  it('is the one that was started on it, whatever was started on another since', () => {
    reviewed('task-a', code(40, 'a'));
    reviewed('task-b', code(40, 'b'));
    git('checkout', '-q', 'task-a');
    write(CLAIMS, code(41, 'a'));
    assert.match(recorded().said, /^Recorded for /);
    git('checkout', '-q', '-f', 'task-b');
    write(CLAIMS, code(70, 'b'));
    again();
    git('checkout', '-q', '-f', 'task-a');
    write(CLAIMS, code(70, 'a'));
    assert.match(recorded().said, /read 30 lines of code/);
    assert.match(
      again().said,
      /^The list in \.practices\/found\.md was of another review\..+\n1 file and 30 added lines since the review\./,
    );
    assert.match(brief('the-fixes'), /^> Do task-a\.$/m);
  });

  // Regression: after each of these none was found, and what nobody had read was recorded.
  it('is not guessed for work with another name by now, and is found when its author gives the old one', () => {
    for (const [start, change, name] of [
      ['git checkout -q -b old-1 main', 'git branch -m new-1', 'old-1'],
      ['git checkout -q -b old-2 main', 'git checkout -q --detach', 'old-2'],
      ['git checkout -q main', 'git switch -q -c new-3', 'main'],
      ['git checkout -q --detach main', 'git switch -q -c new-4', 'HEAD'],
    ]) {
      const inRoot = (command) => run(`cd '${root}' && ${command}`);
      const says = change.replace(/\W/g, '_');
      git('checkout', '-q', '-f', 'main');
      rmSync(join(root, CLAIMS), { force: true });
      inRoot(start);
      write(CLAIMS, code(40, says));
      review('--task', `Before ${change}`);
      inRoot(change);
      write(CLAIMS, code(41, says));
      const { status, said } = recorded();
      assert.equal(status, 2, change);
      const [none, others] = said.split(OTHERS);
      assert.match(none, /^practice-review: no review was started /);
      assert.match(others, new RegExp(`^ {2}--started-on ${name} +Before ${change}\n`));
      assert.match(recorded('--started-on', name).said, /^Recorded for /, change);
    }
  });

  it('has to be named in the middle of a rebase, with no branch checked out, and is there after it', () => {
    const here = checkout({ ...ASKED, [HOSTS]: code(3) });
    const change = (says) => {
      here.write(HOSTS, code(3, says));
      here.commit(says, 'apps');
    };
    change('mine');
    here.review('--task', 'Do it.');
    here.git('checkout', '-q', 'main');
    change('theirs');
    here.git('checkout', '-q', 'feature');
    assert.throws(() => here.git('rebase', 'main'), { stdout: /CONFLICT/ });
    here.write(HOSTS, code(33, 'both'));
    const inTheMiddle = here.review('--record', 'fixed').said;
    assert.ok(inTheMiddle.startsWith(noneOn('here, with no branch checked out')), inTheMiddle);
    assert.match(
      here.review('--record', 'fixed', '--started-on', 'feature').said,
      /read 33 lines of code/,
    );
    here.git('add', HOSTS);
    here.git('-c', 'core.editor=true', 'rebase', '--continue');
    assert.match(here.review('--record', 'fixed').said, /read 33 lines of code/);
  });

  it('is kept when its author gives the name of one of other work', () => {
    reviewed('mine');
    git('checkout', '-q', '-f', '-b', 'of-hosts', 'main');
    write(HOSTS, code(40, 'host'));
    review('--task', 'Do the hosts.');
    git('checkout', '-q', '-f', 'mine');
    const { status, said } = recorded('--started-on', 'of-hosts');
    assert.equal(status, 2);
    assert.match(said, /started on `of-hosts` is of other work: .+ Its task was: Do the hosts\.\n/);
    assert.match(recorded().said, /The task of its review was: Do mine\.\n$/);
  });

  it('is its own from then on, however often its author gives the old name', () => {
    reviewed('first');
    git('branch', '-m', 'second');
    const named = ['--started-on', 'first'];
    write(CLAIMS, code(70));
    assert.match(recorded(...named).said, /read 30 lines of code/);
    assert.match(again().said, /^1 file and 30 added lines since the review\./);
    assert.match(brief('the-fixes'), /^> Do first\.$/m);
    for (const option of [named, []]) assert.match(recorded(...option).said, /^Recorded for /);
  });

  it('brings along the second look that was taken', () => {
    reviewed('looked-at');
    write(CLAIMS, code(70));
    again();
    git('branch', '-m', 'looked-at-since');
    assert.match(recorded('--started-on', 'looked-at').said, /^Recorded for /);
  });

  // Regression: it was asked for again, since the branch had the review as it was before that look.
  it('is the one that had its second look last, on this branch or on the one it was started on', () => {
    reviewed('under');
    git('checkout', '-q', '-b', 'over-it');
    assert.match(recorded('--started-on', 'under').said, /^Recorded for /);
    git('checkout', '-q', 'under');
    write(CLAIMS, code(70));
    again();
    commit('fixes', 'apps');
    git('checkout', '-q', 'over-it');
    git('merge', '-q', 'under');
    for (const option of [['--started-on', 'under'], []])
      assert.match(recorded(...option).said, /^Recorded for /);
  });

  it('gives way to one that was started later, and not to an older one', () => {
    reviewed('older');
    reviewed('newer');
    git('branch', '-M', 'older');
    write(CLAIMS, code(41));
    again('--started-on', 'newer');
    assert.match(brief('the-fixes'), /^> Do newer\.$/m);
    reviewed('newest');
    assert.deepEqual(recorded('--started-on', 'newer'), {
      status: 2,
      said: 'practice-review: a newer review was started here. Leave --started-on out to go on with that one\n',
    });
  });

  // Regression: with the name it said to leave the name out, and without it to start another review.
  it('does not give way to a newer one of other work, on a name that was used before', () => {
    reviewed('named-otherwise');
    git('checkout', '-q', '-f', '-b', 'used-before', 'main');
    write(HOSTS, code(40, 'host'));
    review('--task', 'Do the hosts.');
    git('checkout', '-q', '-f', '-B', 'used-before', 'named-otherwise');
    assert.match(
      recorded().said,
      /started here is of other work: .+ Its task was: Do the hosts\.\n/,
    );
    for (const option of [['--started-on', 'named-otherwise'], []])
      assert.match(recorded(...option).said, /The task of its review was: Do named-otherwise\.\n$/);
  });

  it('is named to whoever has none with the first words of its task, the last three alone', () => {
    for (const [branch, ...task] of [
      ['fourth', '--task', 'Do the fourth.'],
      ['no-task'],
      ["it's-odd", '--task', `\nLet a guest\n\n  leave me ${'🙂'.repeat(60)}`],
      ['main', '--task', 'Do the last.'],
    ]) {
      git('checkout', '-q', '-f', '-B', branch, 'main');
      write(CLAIMS, code(40));
      review(...task);
    }
    git('checkout', '-q', '-b', 'none-yet');
    assert.equal(
      recorded().said,
      [
        `${noneOn('on `none-yet`')}${OTHERS}  --started-on main            Do the last.`,
        `  --started-on 'it'\\''s-odd'   Let a guest leave me ${'🙂'.repeat(39)}…`,
        '  --started-on no-task         (none was given)\n',
      ].join('\n'),
    );
  });

  it('is named to go on with it, by the whole name it was started on', () => {
    for (const other of [['--task', 'x'], ['--skip', 'x'], []])
      assert.deepEqual(review(...other, '--started-on', 'main'), {
        status: 2,
        said: 'practice-review: --started-on says which review --again or --record goes on with, so it needs one of them\n',
      });
    reviewed('whole');
    // Git would find something by the last two.
    for (const name of ['no-such', 'whole~1', '../heads/whole']) {
      const { status, said } = recorded('--started-on', name);
      assert.equal(status, 2);
      assert.ok(said.startsWith(`${noneOn(`on \`${name}\``)}${OTHERS}`), said);
    }
  });
});
