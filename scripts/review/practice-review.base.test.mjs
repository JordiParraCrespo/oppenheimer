/**
 * What `--base` names: where the change that a review reads starts. That none of the work of others is
 * in it is in `practice-review.merges.test.mjs`.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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

describe('the base of a review', () => {
  const { root, git, write, commit, review, brief, reviewed } = checkout({
    ...ASKED,
    [HOSTS]: code(3),
  });
  const startedFrom = (...base) =>
    review('--task', 'x', ...base.flatMap((name) => ['--base', name]));

  // Regression: a commit made on the `main` here, which nobody has checked, was in no review that named it.
  it('is the main of the server also where main is named', () => {
    git('checkout', '-q', 'main');
    write(HOSTS, code(43));
    commit('on main, and not pushed', 'apps');
    git('checkout', '-q', '-b', 'of-main');
    for (const base of [[], ['main'], ['origin/main']])
      assert.match(startedFrom(...base).said, /^1 file and 40 added lines since (origin\/)?main\./);
  });

  it('is a branch that the server alone has, and nothing that nobody has', () => {
    git('clone', '-q', '--bare', '.', '.git/server.git');
    git('remote', 'add', 'origin', '.git/server.git');
    git('push', '-q', 'origin', 'of-main:lower');
    git('update-ref', '-d', 'refs/remotes/origin/lower');
    write(CLAIMS, code(50));
    for (const base of ['lower', 'origin/lower']) {
      assert.match(startedFrom(base).said, /^1 file and 50 added lines since /, base);
      git('update-ref', '-d', 'refs/remotes/origin/lower');
    }
    for (const base of ['lowr', 'origin/lowr', '0123456'])
      assert.deepEqual(startedFrom(base), {
        status: 2,
        said: `practice-review: there is no branch or commit \`${base}\` here, and the remote has no branch of that name. A commit that only the remote has is named by its full id. If it was a branch, and is merged into \`main\`: git merge origin/main, and leave --base out\n`,
      });
  });

  // Regression: the refusal said of a short id that no server has the commit, and to leave --base out.
  it('is a commit that the server alone has, by its full id', () => {
    const onServer = (...args) => git('--git-dir', '.git/server.git', ...args).trim();
    const id = onServer('commit-tree', '-p', 'lower', '-m', 'of somebody else', 'lower^{tree}');
    onServer('update-ref', 'refs/heads/theirs', id);
    assert.match(startedFrom(id.slice(0, 7)).said, / is named by its full id\. /);
    assert.match(startedFrom(id).said, /^1 file and 50 added lines since /);
  });

  // Regression: the refusal said that the remote has no such branch, and nobody had been able to ask it.
  it('says that the remote does not answer, where it does not', () => {
    git('remote', 'set-url', 'origin', '.git/gone.git');
    assert.deepEqual(startedFrom('lowr'), {
      status: 2,
      said: 'practice-review: there is no branch or commit `lowr` here, and the remote does not answer. Once it does, `git fetch origin`, and run this again\n',
    });
    git('remote', 'set-url', 'origin', '.git/server.git');
  });

  // Regression: the refusal said that the branch is nowhere, and to leave --base out. The reviewers would
  // have read all that is below as the work of this branch.
  it('says that a branch is on the remote where it is, and could not be fetched', () => {
    // Git keeps no `origin/lower` beside an `origin/lower/part`.
    git('update-ref', '-d', 'refs/remotes/origin/lower');
    git('update-ref', 'refs/remotes/origin/lower/part', 'main');
    assert.deepEqual(startedFrom('lower'), {
      status: 2,
      said: 'practice-review: `lower` is on the remote and could not be fetched. `git fetch origin lower` says why. Then run this again\n',
    });
    git('update-ref', '-d', 'refs/remotes/origin/lower/part');
  });

  // Regression: git kept what it fetched under no name, and the refusal said that no server has it.
  it('is a branch that the server alone has also in a clone that follows one branch', () => {
    git('config', 'remote.origin.fetch', '+refs/heads/main:refs/remotes/origin/main');
    assert.match(startedFrom('lower').said, /^1 file and 50 added lines since /);
  });

  // Regression: each ended in git's own words, and only a review of the whole stack went on.
  it('says how to go on where a branch has no commit in common with this one here', () => {
    git('branch', 'apart', 'main');
    git('checkout', '-q', '-f', '-b', 'alone', 'main');
    write(CLAIMS, code(50));
    startedFrom('apart');
    write(FOUND, '- one: fixed\n');
    write(CLAIMS, code(51));
    const another = git('commit-tree', '-m', 'another root', 'HEAD^{tree}').trim();
    git('update-ref', 'refs/heads/apart', another);
    assert.match(review('--record', 'fixed').said, /^Recorded for /);
    assert.match(review('--again').said, /^1 file and 1 added line since the review\./);
    assert.deepEqual(startedFrom('apart'), {
      status: 2,
      said: "practice-review: this branch and `apart` have no commit in common here. If one was fetched with a depth: git fetch --unshallow origin. If not, give --base the commit that this branch's own work comes after\n",
    });
    assert.match(
      review('--record', 'fixed').said,
      /^Recorded for /,
      'the last review is still there',
    );
  });

  it('is what this branch had committed where its own name is given, and what it commits next is new', () => {
    reviewed('named-itself');
    write(CLAIMS, code(130));
    assert.match(startedFrom('named-itself').said, /^1 file and 90 added lines since /);
    write(CLAIMS, code(160));
    commit('next', 'apps');
    assert.match(review('--record', 'fixed').said, /has read 30 lines of code /);
  });

  // Regression: each said that nothing needs a review, and the last one was gone.
  it('leaves the last review where nothing came after it, or nothing that needs one', () => {
    reviewed('all-of-it');
    for (const base of ['all-of-it', 'HEAD']) {
      const { status, said } = startedFrom(base);
      assert.equal(status, 2);
      assert.ok(said.startsWith(`practice-review: nothing has changed since \`${base}\`. `), said);
    }
    write('docs/claims.md', 'A claim runs out.\n');
    assert.match(
      startedFrom('HEAD').said,
      /^1 file and 1 added line since HEAD\.\n.*needs no review/,
    );
    assert.match(brief(), /1 file and 40 added lines/);
    assert.match(review('--record', 'fixed').said, /^Recorded for /);
  });

  // Regression: the record said nothing of it, and the push went with half of the branch unread.
  it('leaves files unread, which the record names, and none that main or an earlier review has read', () => {
    git('checkout', '-q', '-f', '-b', 'half-of-it', 'main');
    git('clean', '-fdq', 'docs');
    write(HOSTS, code(60));
    write('docs/hosts.md', 'Sixty of them.\n');
    commit('one', 'apps', 'docs');
    write(CLAIMS, code(40));
    commit('two', 'apps');
    const THE_LAST = 'refs/practice-review/half-of-it';
    const ONLY = ` Its review read only what came after its --base, and not the earlier changes in ${HOSTS}.`;
    for (const [base, count, only] of [
      ['HEAD~1', 40, ONLY],
      [THE_LAST, 41, ONLY],
      [THE_LAST, 42, ONLY],
      ['HEAD~2', 42, ''],
      [THE_LAST, 43, ''],
      ['main~1', 43, ''],
    ]) {
      write(CLAIMS, code(count));
      assert.equal(startedFrom(base).status, 0, base);
      const { said } = review('--record', 'fixed');
      assert.ok(said.includes(`reviewed.json.${only} The task of its review was: `), said);
    }
  });

  // Regression: it said that there is no main, and nothing of where to get one.
  it('is there once a clone of one commit has fetched what the refusal says', () => {
    const clone = join(root, '.git/clone');
    reviewed('cloned');
    git('clone', '-q', '--depth', '1', '-b', 'cloned', `file://${root}`, clone);
    const started = () =>
      spawnSync('node', [join(clone, 'scripts/review/practice-review.mjs'), '--task', 'x'], {
        encoding: 'utf8',
      });
    const [fetchIt] = /git fetch .*/.exec(started().stderr);
    run(`cd '${clone}' && ${fetchIt} 2>&1`);
    assert.match(started().stdout, /^1 file and 40 added lines since main\./);
  });
});
