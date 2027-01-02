---
name: correct
description: "Find the mistakes agents keep repeating in this repo and make each one impossible: architecture first, then types, then a check whose message names the fix, then a test, then a question for a fresh reviewer, and a rule that only its text holds last. Proves each new check fails on a real past mistake and keeps `scripts/practices/held.json`, the map of what holds each rule, true. Use for /correct, or when the operator corrects an agent for a mistake the repo already has a rule about."
disable-model-invocation: true
argument-hint: "[a correction, a mistake class, or nothing to mine history]"
---

# Correct

Adapted from poteto's `correct` skill in pstack (MIT, `cursor/plugins` at
`1e5c90a`).

The operator keeps correcting agents in this repo for the same mistakes.
Change the repo so the next agent cannot make them.

Assume every contributor is an agent that sees only the files it opened,
copies the nearest example, and takes the shortest path that compiles. Design
the repo so a change that looks right from one file is right for the whole
repo. A rule that only its text holds reaches the agents that open its
document, and nothing fails when one of them skips it.

## Find the mistake classes

Start narrow. With an argument, the class is that correction. Without one,
take the rules that nothing holds yet, which `node scripts/checks/repo/rules-held.mjs
<file>` prints under each heading of a document as `left` or `text`, and pick
the one that has cost the most. Mine wider only when neither gives a class,
or when the operator asks for a sweep:

- `git log origin/main` for `revert` commits and for `fix` commits that
  undo something an agent wrote earlier;
- review comments and `Claude Code Review` findings on recent pull requests
  (the GitHub MCP tools), and the open `main-red` and `frontend-audit`
  issues;
- the comments in the code that explain a workaround, and the rules in
  `.agents/rules/` and every `AGENTS.md` that say *never* or *always*;
- every `left` and `text` that `rules-held.mjs` prints, document by document.

Group what you find into classes. A class counts once it has happened twice.
One incident is a bug fix, not a class.

## Fix each class at the highest level that works

1. **Eliminate it with architecture.** Give each piece of state one owner and
   each task one supported way. Hide internals so the wrong import fails: a
   dependency-cruiser rule (`apps/api/.dependency-cruiser.cjs`, the frontend
   tier's), `apps/runner/internal/arch/arch_test.go`, a `noRestrictedImports`
   in `biome.json`. Replace a hand-synced list with one source of truth or a
   coverage spec that holds the two sides together, the way
   `scripts/checks/repo/environment-coverage.test.mjs` holds `.env.example`.
   Delete old ways and dead code an agent would copy.
2. **Make the bad state unwritable with types**: a Zod schema in
   `packages/shared`, a union instead of a string, a branded id. If bad code
   still compiles, add a check whose message names the file, type or function
   to use instead. What a script can see in the code is a **practice**, one
   file in an area of `scripts/practices/`. `scripts/practices/README.md` says how to
   write and test one, and how its ledger lets the old breaches stand and
   fails a new one. Three kinds of rule have a check that sees more:
   - the layout of a module or a feature: a class in
     `scripts/checks/api/structure/` or `scripts/checks/frontend/structure/`,
     listed in the `structure.mjs` beside that folder;
   - what only the running API or its schema knows: a coverage spec under
     `apps/api/src/__tests__/`;
   - Go: a test under `apps/runner/internal/arch/`.
3. **Test the behaviour.** Fix or delete any test that would still pass if
   every function it calls returned nothing; the bar is `test-audit`.
4. **Ask a fresh reviewer where it takes judgment**: a question in
   `scripts/practices/questions/` (the same README, "A question").
5. **Leave it to its text last**, and say in `held.json` why nothing better
   holds it.

A practice and a question name the heading that states their rule. Where no
document states it yet, write it first, in the `.agents/rules/` file whose
`paths` cover the code or the nearest `AGENTS.md`.

## Fix and prove

Fix one class per run by default, in its own commit; a sweep the operator
asked for fixes the most frequent classes, one commit each.

Prove each new check fails on a real past mistake. That commit predates the
check, so bring the two together: replay the mistake onto the current tree
(`git show <sha> -- <paths> | git apply`, or revert the fix that undid it),
or check the commit out (`git worktree add <scratch> <sha>`) and copy the new
check and its config into it. Run the check, paste the failure, then drop the
replay. A check that has never failed on real code proves nothing.

Run the same command locally and in CI. CI is local here: its `Practices` step
and the hook at the end of a task find a new practice by themselves, and
`/practice-review` finds a new question. Only a check that no step runs yet
needs one, in `scripts/ci/plan.mjs` and nowhere else, behind the root
`package.json` script a contributor would type.

An exception goes on the offending line with its reason (`// allow(<id>):
<why>` where the practice takes one, `biome-ignore lint/...: <why>`), and with
an expiry where the tool can hold one, as `expiresAt` does for flags. Say in
the pull request who approved it.

## Keep the rule table

`scripts/practices/held.json` says what holds each heading of the rule
documents: a check, a question, or its text alone. `node
scripts/checks/repo/rules-held.mjs <file>` prints it together with the practices and
questions that name the heading themselves. `pnpm check:practices` fails for a
heading that nothing holds, and for one that a check or a question holds while its
line does not say how much of it. The README says what a line is ("A line in the
map"). Each correction updates it:

- a practice or a question whose `rule` is that heading is not repeated in the
  line, any other check or question is named there, and either way the line says
  `"in part"`, with the rule that is still free, or `"no hole known": true`;
- if the rule was already there and its line says `text`, or `in part` names
  it, the correction is a repeat: fix it at the highest level in the same
  change and update the line;
- a line whose check does not fail for this rule is the worst kind, because it
  reads as safe; fix the line or the check. The script sees that the file and the
  name in it are there, that something starts a check in
  `scripts/checks/<area>/`, that the CI plan runs a script of the root `package.json`, and that a package's script does
  not pass when it fails, and no more;
- drop a rule's text once its mistake cannot happen.

A line this run finds stale is this run's to fix, in the same change.

**Reply:** each class with its evidence (commits, comments, counts), the level
you picked and why a higher level did not work, the past mistake each new
check fails on, and the lines you changed in `held.json`.
