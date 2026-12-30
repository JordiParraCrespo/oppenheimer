#!/usr/bin/env node
// PreToolUse hook: a branch is not pushed, and its pull request is not opened
// or updated, until what it changes has been checked. What each check covers
// and what answers it is `verification.mjs`:
//
// - in a cloud session, code that runs in the product is checked on the local
//   stack the SessionStart hook brought up (`scripts/stack/cloud-warmup.sh`);
// - everywhere, an agentic change (what a model is shown or can call: the
//   bots, the agent engines, the prompts) is checked by an eval that passed
//   on it;
// - everywhere, a change that raises one of the reviewers' questions
//   (`scripts/practices/questions/`) is reviewed by agents that did not write
//   it, and so are larger fixes made after that; code that no question is about
//   is read again by whoever wrote it.
//
// It gates the same calls as the screenshot guard (`publishes` there), on the
// checkout each publishes from. `pnpm ci:local` asks for the same verdict
// first (`push-ready.mjs`). A record of why a check does not apply
// (`stack.mjs skip`, `record.mjs --skip`, `practice-review.mjs --skip`)
// answers it as well as a run: the gate makes the check the default, not a
// wall. A run that checks nothing by design sets
// `OPPENHEIMER_VERIFY_GUARD=off`. Cases are in `.agents/hooks/verify-guard.test.mjs`.
//
// Its `timeout` in `.claude/settings.json` is far above what it needs, because
// past it the push goes ahead unasked: on a branch of 4,000 files it takes 7
// seconds, and the fetch of main up to 8 more.

import { existsSync } from 'node:fs';
import { enableCompileCache } from 'node:module';
import { join } from 'node:path';
import { isMain } from './is-main.mjs';
import { runGuard } from './screenshot-guard.mjs';
import { owed } from './verification.mjs';

const HOW = {
  stack:
    'Follow the `local-stack` skill: `node scripts/stack/stack.mjs status`, then the suite that its table names, or drive the change through the console. Record it with `node scripts/stack/stack.mjs verified "<what you ran and saw>"`. If nothing that it changes can be seen running (a type, a log line), record why with `node scripts/stack/stack.mjs skip "<why>"`, and say the same in the pull request.',
  evals:
    'The change is agentic: run the evals that cover it, e.g. `pnpm eval:bot-skills --runs 1`. `scripts/evals/README.md` says what each one covers. A new tool, prompt or rule first gets a case of its own that fails without the change. A green run records itself. If no eval can see the change (a rename, a mapper), record why with `node scripts/evals/record.mjs --skip "<why>"`, and say the same in the pull request. If one can and no model can be reached here, the user decides: ask once, and record their answer as the why.',
  practices:
    'Where fresh agents have read this branch already and only a fix or a merge came after, do not start over. Record it once more, with what changed since: `node scripts/review/practice-review.mjs --record "<what the review found, what was done, and what changed since>"`. It says when somebody has to read that first. Otherwise follow the `practice-review` skill: `node scripts/review/practice-review.mjs --task "<what was asked>"` writes a brief for each fresh agent, and names the files that you have to read again yourself. Add `--base <branch>` where yours was cut from another branch than `main`. Fix what holds up, and have larger fixes read too: `node scripts/review/practice-review.mjs --again`. Then record it. If it was reviewed in another checkout, or if the change needs none (a revert), say so with `node scripts/review/practice-review.mjs --skip "<why>"`, and in the pull request.',
};

/** The message that refuses publishing the checkout at `root`, or null. */
export function verdict(root, options) {
  // A checkout pruned of `scripts/` has no stack, evals or practices review to ask for.
  if (!existsSync(join(root, 'scripts/stack/stack.mjs'))) return null;
  const missing = owed(root, options);
  if (missing.length === 0) return null;
  return missing
    .map(({ name, text, files, isBroken }) =>
      isBroken ? text : [text, HOW[name], files].join('\n'),
    )
    .join('\n\n');
}

if (isMain(import.meta.url)) {
  // Most of what a push waits for here is TypeScript loading, for the fingerprints.
  enableCompileCache();
  runGuard((root) => verdict(root), 'OPPENHEIMER_VERIFY_GUARD');
}
