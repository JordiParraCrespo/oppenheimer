#!/usr/bin/env node
// What a push from this checkout waits for: the verdicts of the two push guards
// (`screenshot-guard.mjs`, `verify-guard.mjs`), asked for before there is a
// push. It says what is owed in the words of each guard, and exits 1.
//
// `pnpm ci:local` runs it first, and every other job of the run waits for it
// (`scripts/ci/plan.mjs`). A hook runs only in a session that was started in
// the checkout, and in any other this is the one place where the review, the
// stack, the evals and the screenshots are asked for. A guard that is switched
// off (`OPPENHEIMER_VERIFY_GUARD=off`, `OPPENHEIMER_SCREENSHOT_GUARD=off`) asks
// for nothing here either, and the run's report says so. Cases are in
// `.agents/hooks/push-ready.test.mjs`.

import { enableCompileCache } from 'node:module';
import { checkoutRoot, reasonFrom, verdict as screenshots } from './screenshot-guard.mjs';
import { verdict as checks } from './verify-guard.mjs';

const GUARDS = [
  { verdict: screenshots, off: 'OPPENHEIMER_SCREENSHOT_GUARD', asks: 'the screenshots' },
  {
    verdict: checks,
    off: 'OPPENHEIMER_VERIFY_GUARD',
    asks: 'the review, the run on the stack and the evals',
  },
];
const isOff = ({ off }) => process.env[off] === 'off';

const WAY_ON =
  'While you mend another job, `pnpm ci:local --skip push-ready` runs the others without asking. ' +
  'A report made like that is not one for a pull request.';

enableCompileCache();
const root = checkoutRoot(process.cwd());
for (const { off, asks } of GUARDS.filter(isOff)) {
  // Beginning like this, a line reaches the report (`REMARK` in `scripts/ci/run.mjs`).
  console.log(`⚠ ${off}=off: ${asks} were not asked for.`);
}
const reasons = GUARDS.filter((guard) => !isOff(guard))
  .map(({ verdict }) => reasonFrom(verdict, root))
  .filter(Boolean);
if (reasons.length > 0) {
  const said = [`The branch in ${root} is not ready to be pushed.`, ...reasons, WAY_ON];
  console.error(said.join('\n\n'));
  process.exitCode = 1;
}
