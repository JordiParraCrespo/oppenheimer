---
name: correct
description: "Find the mistakes agents keep repeating in this repo and make each one impossible: architecture first, then types, then a check whose error names the fix, then a test, and an agent rule last. Proves each new check fails on a real past mistake and keeps `.agents/enforcement.md`, the table pairing every rule with what enforces it, current (creating it on the first run). Use for /correct, or when the operator corrects an agent for a mistake the repo already has a rule about."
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
take the "Open" rows of `.agents/enforcement.md`, once it exists, and pick
the one that has cost the most. Mine wider only when neither gives a class,
or when the operator asks for a sweep:

- `git log origin/main` for `revert` commits and for `fix` commits that
  undo something an agent wrote earlier;
- review comments and `Claude Code Review` findings on recent pull requests
  (the GitHub MCP tools), and the open `main-red` and `frontend-audit`
  issues;
- the comments in the code that explain a workaround, and the rules in
  `.agents/rules/` and every `AGENTS.md` that say *never* or *always*;
- every row of `.agents/enforcement.md` whose enforcer is "rule text
  only".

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
   file in `scripts/practices/`. `scripts/practices/README.md` says how to
   write and test one, and how its ledger lets the old breaches stand and
   fails a new one. Three kinds of rule have a check that sees more:
   - the layout of a module or a feature: `scripts/checks/api/structure.mjs`,
     `scripts/checks/frontend/structure.mjs`;
   - what only the running API or its schema knows: a coverage spec under
     `apps/api/src/__tests__/`;
   - Go: a test under `apps/runner/internal/arch/`.
3. **Test the behaviour.** Fix or delete any test that would still pass if
   every function it calls returned nothing; the bar is `test-audit`.
4. **Write an agent rule last, only for judgment calls**, in the
   `.agents/rules/` file whose `paths` cover the code, or the nearest
   `AGENTS.md`.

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
and the hook at the end of a task find a new practice by themselves. Only a check
that no step runs yet needs one, in `scripts/ci/plan.mjs` and nowhere else, behind
the root `package.json` script a contributor would type.

An exception goes on the offending line with its reason (`// allow(<id>):
<why>` where the practice takes one, `biome-ignore lint/...: <why>`), and with
an expiry where the tool can hold one, as `expiresAt` does for flags. Say in
the pull request who approved it.

## Keep the rule table

`.agents/enforcement.md` pairs every rule with what enforces it: the rule,
where it is written, what fails when it is broken, and where that runs (the
shell hook, the Stop hook, a `ci:local` step). Rules nothing enforces sit
first, under an "Open" heading. If the file does not exist yet, create it,
starting with the rules this run touched, and point at it from the
guardrails rule ("Stage files by path") of the root `AGENTS.md`. Each correction updates
it:

- a new rule gets a row naming its enforcer and the command that runs it;
- if the rule was already there and its row says "rule text only", the
  correction is a repeat: fix it at the highest level in the same change and
  update the row;
- a row whose enforcer is claimed but runs nowhere is the worst kind, because
  it reads as safe; fix the claim or the enforcer;
- drop a row's prose once its mistake cannot happen.

Nothing checks the table yet, so a row this run finds stale or missing is
this run's to fix, in the same change.

**Reply:** each class with its evidence (commits, comments, counts), the level
you picked and why a higher level did not work, the past mistake each new
check fails on, and the rows you changed in `.agents/enforcement.md`.
