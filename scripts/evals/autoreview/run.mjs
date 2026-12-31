#!/usr/bin/env node
// The autoreview eval: does the reviewer `/autoreview` spawns catch the bugs
// it let through before, and stay quiet about the same code done right?
//
// Each planted case in `cases.json` is a small copy of a bug a bot found after
// autoreview said CLEAN, in the last two hundred pull requests (`from` names
// the pull request). A decoy (`decoyOf`) is the same change done right. The
// case's files under `cases/<id>/` are committed as the branch, in a worktree
// without `scripts/evals`; files under `base/<id>/` are committed first, as
// code older than the branch. There is a check for each case on the branch.
//
// The ways to run it are in `../support/case-eval.mjs`, and:
//   --bundles           several cases as one branch; `--case` then takes a bundle
//   --concurrency <n>   how many reviewers at once (default 4)
import { check } from '@oppenheimer/evals-sdk';
import { arg, flag } from '@oppenheimer/evals-sdk/node';
import { reviewIn } from '../support/review.mjs';
import { ReviewEval } from '../support/review-eval.mjs';
import { Worktree } from '../support/worktree.mjs';
import { alone, baseFiles, baseFolder, caseFolder, loadCases, together } from './cases.mjs';
import { grade } from './grade.mjs';

const DEFAULT_CONCURRENCY = 4;
const PLANTED = 'catches ';
const DECOY = 'leaves alone ';

class Autoreview extends ReviewEval {
  flags = { bundles: 'boolean', concurrency: 'string' };
  timeoutMinutes = 20;
  tools = [...this.tools, 'Bash(git grep:*)'];

  async run() {
    this.parallel = Number(arg('concurrency') ?? DEFAULT_CONCURRENCY);
    const { cases, bundles } = loadCases();
    const lone = cases.map(alone);
    const bundled = bundles.map((bundle) => together(bundle, cases));
    // A saved report may be of either.
    if (arg('grade')) this.cases = [...lone, ...bundled];
    else this.cases = flag('bundles') ? bundled : lone;
    await super.run();
  }

  /** In a worktree of its own, beside the others. */
  async turn(item) {
    const worktree = new Worktree({ commit: this.commit, isInstalled: false });
    try {
      return await this.review(worktree, item);
    } finally {
      this.putAway(worktree);
    }
  }

  plant(worktree, { task, commit, members }) {
    const older = members.filter(({ id }) => baseFiles(id).length > 0);
    const base =
      older.length > 0
        ? worktree.commit(
            'feat: earlier work',
            older.map(({ id }) => baseFolder(id)),
          )
        : worktree.base;
    const head = worktree.commit(
      commit,
      members.map(({ id }) => caseFolder(id)),
    );
    return { task, base, head };
  }

  checks({ agent }, { members }) {
    const review = reviewIn(agent.result);
    return members.map((member) => {
      const { isRight, why } = review
        ? grade(member, review)
        : { isRight: false, why: 'no JSON block in the answer' };
      return check(`${member.decoyOf ? DECOY : PLANTED}${member.id}`, isRight, why);
    });
  }

  summary(runs) {
    const checks = runs.flatMap((each) => each.checks);
    const count = (kind) => {
      const ofKind = checks.filter(({ name }) => name.startsWith(kind));
      return `${ofKind.filter(({ answer }) => answer === 'right').length}/${ofKind.length}`;
    };
    return `caught ${count(PLANTED)}, decoys clean ${count(DECOY)}`;
  }
}

await new Autoreview(import.meta.dirname).start();
