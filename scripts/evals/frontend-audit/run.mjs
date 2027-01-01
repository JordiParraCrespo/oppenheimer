#!/usr/bin/env node
// Does the frontend-audit prompt find what it should, and only that?
//
// Each case in `cases.json` is a small change to `apps/web`, committed on top
// of the code under test in a worktree without `scripts/evals`, the way a
// day's merge lands before the routine runs. A case plants the rule breaks
// that its `expect` names. One that names none is a decoy, which looks like a
// break and is not.
//
// The auditor runs the skill exactly as the routine does, in diff mode against
// the commit before the case, and must end with the skill's JSON block. There
// is a check for each expected finding, and one for noise: a `medium` or
// `high` finding on a case file that no expectation names, for a rule not in
// `tolerate`.
//
// The ways to run it are in `../support/case-eval.mjs`; `validate.mjs` holds
// the cases to the console as it is.
import { check } from '@oppenheimer/evals-sdk';
import { counted } from '../../lib/text.mjs';
import { reviewIn } from '../support/review.mjs';
import { ReviewEval } from '../support/review-eval.mjs';
import { Worktree } from '../support/worktree.mjs';
import { caseFolder } from './cases.mjs';
import { grade } from './grade.mjs';

const NO_NOISE = 'no noise';

class FrontendAudit extends ReviewEval {
  tools = [
    ...this.tools,
    'Skill',
    'Bash(pnpm:*)',
    'Bash(npx:*)',
    'Bash(git status:*)',
    'Bash(git merge-base:*)',
  ];
  // A case changes `apps/web`, and nothing here is photographed: without this the screenshot guard
  // refuses an auditor that pushes, and the answer ends on that instead of the JSON block. The
  // verification guard would ask it for a review by other agents.
  env = { OPPENHEIMER_SCREENSHOT_GUARD: 'off', OPPENHEIMER_VERIFY_GUARD: 'off' };

  // The frontend packages are built so that `pnpm arch` and the typecheck resolve them.
  checkOut(commit) {
    return new Worktree({ commit, packages: ['@oppenheimer/web'] });
  }

  plant(worktree, { id, commit }) {
    worktree.commit(commit, [caseFolder(id)]);
    return { base: worktree.base };
  }

  checks({ agent }, item) {
    const audit = reviewIn(agent.result);
    const { expected, noise } = grade(item, audit ?? { findings: [] }, this.tolerate);
    const said = noise.map((n) => `${n.rule} ${n.severity} on ${n.file}: ${n.summary ?? ''}`);
    const finds = expected.map(({ rule, file, isFound }) =>
      check(`finds ${rule} on ${file}`, isFound),
    );
    if (!audit) return [check('ends with the JSON block', false), ...finds];
    return [...finds, check(NO_NOISE, noise.length === 0, said.join('\n'))];
  }

  summary(runs) {
    const checks = runs.flatMap((each) => each.checks);
    const found = checks.filter(({ name }) => name.startsWith('finds '));
    const isRight = ({ answer }) => answer === 'right';
    const noisy = checks.filter((each) => each.name === NO_NOISE && !isRight(each));
    return `found ${found.filter(isRight).length}/${found.length}, noise in ${counted(noisy.length, 'run')}`;
  }

  show(turn, item) {
    const audit = reviewIn(turn.agent.result);
    const outside = audit ? grade(item, audit, this.tolerate).outside : 0;
    return `${super.show(turn, item)}${outside ? `, ${outside} outside the change` : ''}`;
  }
}

await new FrontendAudit(import.meta.dirname).start();
