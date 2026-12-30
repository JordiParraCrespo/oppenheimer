/**
 * On which branches a review answers that was given a `--base`: on that of its own
 * layer, whatever its name is, and on none below it. The one below still has work
 * that nobody read, also once the upper one is merged into it.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { owed } from '../../.agents/hooks/verification.mjs';
import { ASKED, CLAIMS, checkout, code, HOSTS } from './practice-review/review-harness.mjs';

describe('the review of one layer of a stack', () => {
  const { root, git, write, commit, review } = checkout({ ...ASKED, [HOSTS]: code(3) });
  const recorded = (...args) => review('--record', 'fixed', ...args);
  const isOwed = () => owed(root, { fetch: false }).some(({ name }) => name === 'practices');

  // Regression: once the two were one branch, the review of the upper one answered for the lower one too.
  it('says what it has not read, and is not taken for a review of the layer below', () => {
    git('checkout', '-q', '-f', '-b', 'layer-1', 'main');
    write(HOSTS, code(60));
    commit('one', 'apps');
    git('checkout', '-q', '-b', 'layer-2');
    write(CLAIMS, code(40));
    // Before its first commit git has nothing that tells it from the layer below.
    review('--task', 'Do the second.', '--base', 'layer-1');
    commit('two', 'apps');
    git('checkout', '-q', 'layer-1');
    write('apps/api/src/hosts/late.ts', code(5, 'late'));
    commit('what came after the review began', 'apps');
    git('checkout', '-q', 'layer-2');
    git('merge', '-q', '-m', 'merge', 'layer-1');
    assert.match(
      recorded().said,
      / read only what came after `layer-1`, and not the earlier changes in \S+host\.repository\.ts, \S+late\.ts\. /,
    );
    assert.ok(!isOwed());
    git('checkout', '-q', 'layer-1');
    git('merge', '-q', 'layer-2');
    assert.ok(isOwed());
    assert.doesNotMatch(recorded().said, /--started-on layer-2/);
    const { status, said } = recorded('--started-on', 'layer-2');
    assert.equal(status, 2);
    assert.match(
      said,
      /the review of `layer-2` left out work that this branch had by then\. Leave --started-on out, or start one /,
    );
  });

  // Regression: with a commit as the base, or two layers further down, it answered all the same.
  it('answers on the branch of its layer alone, and on every branch once it read the whole change', () => {
    git('checkout', '-q', '-f', '-b', 'lowest', 'main');
    git('branch', 'still-empty');
    write(HOSTS, code(60));
    commit('lowest', 'apps');
    git('update-ref', 'refs/remotes/origin/of-a-colleague', 'lowest');
    git('checkout', '-q', '-b', 'beside-it', 'main');
    write('apps/api/src/hosts/beside.ts', code(40, 'beside'));
    commit('beside it', 'apps');
    git('checkout', '-q', '-b', 'middle', 'lowest');
    write(CLAIMS, code(40));
    commit('middle', 'apps');
    git('merge', '-q', '-m', 'merge', 'beside-it');
    git('checkout', '-q', '-b', 'top');
    const MIDDLE = git('rev-parse', 'middle').trim();
    let lines = 40;
    for (const [answers, ...base] of [
      [false, '--base', 'middle'],
      [false, '--base', MIDDLE],
      // The copy that was read last, as a refusal names it.
      [false, '--base', 'refs/practice-review/top'],
      [true, '--base', 'still-empty'],
      [true],
    ]) {
      write('apps/api/src/hosts/top.ts', code(lines, 'top'));
      commit('top', 'apps');
      lines += 1;
      review('--task', 'Do it.', ...base);
      recorded();
      assert.ok(!isOwed());
      for (const lower of ['middle', 'lowest', 'beside-it', 'of-a-colleague']) {
        // Where a merge of the top one leaves it.
        git('checkout', '-q', '-B', lower);
        assert.equal(!isOwed(), answers, `${lower}, ${base}`);
        const { status, said } = recorded('--started-on', 'top');
        assert.equal(status === 0, answers, `${lower}, ${base}: ${said}`);
      }
      git('checkout', '-q', 'top');
    }
  });

  // Regression: a branch that had taken this one in counted as this one, and so nobody read its own work.
  it('answers under each other name of its branch, and on none that had more or less by then', () => {
    git('checkout', '-q', '-f', '-b', 'below-mine', 'main');
    write(HOSTS, code(60));
    commit('below mine', 'apps');
    // Regression: a review with no branch checked out goes by the name of that ref too.
    git('update-ref', 'refs/remotes/origin/below-mine', 'below-mine');
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/below-mine');
    git('checkout', '-q', '-b', 'mine');
    write(CLAIMS, code(40));
    commit('mine', 'apps');
    git('update-ref', 'refs/remotes/origin/mine', 'mine');
    git('branch', 'mine-before');
    write(CLAIMS, code(41));
    commit('not pushed yet', 'apps');
    git('branch', 'mine-too');
    git('checkout', '-q', '-b', 'took-it-in', 'below-mine');
    git('merge', '-q', '--no-ff', '-m', 'merge', 'mine');
    git('checkout', '-q', 'mine');
    review('--task', 'Do mine.', '--base', 'below-mine');
    for (const [answers, other] of [
      [true, 'mine-too'],
      [true, 'named-anew'],
      [false, 'mine-before'],
      [false, 'took-it-in'],
    ]) {
      git('checkout', '-q', '-B', other);
      const { status, said } = recorded('--started-on', 'mine');
      assert.equal(status === 0, answers, `${other}: ${said}`);
    }
    git('checkout', '-q', '--detach', 'mine');
    review('--task', 'Do mine.', '--base', 'below-mine');
    assert.match(recorded().said, /^Recorded for 2 /);
    git('checkout', '-q', 'mine');
    assert.match(recorded('--started-on', 'HEAD').said, /^Recorded for 2 /);
  });
});
