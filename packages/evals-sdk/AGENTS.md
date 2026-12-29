# @oppenheimer/evals-sdk — Agent Instructions

How an eval runs and what counts as a pass. Read the root
[`CLAUDE.md`](../../CLAUDE.md) and
[`.agents/rules/edge-cases.md`](../../.agents/rules/edge-cases.md) first,
[`README.md`](./README.md) for the exports, and
[`scripts/evals/README.md`](../../scripts/evals/README.md) for the evals
themselves.

## Rules

- **The core is logic.** Outside `src/node` nothing imports a package, a Node
  module or `src/node`: the API is meant to run an eval in process. `arch`
  holds the imports, `tsconfig.core.json` the globals.
- **It knows no model.** Reaching one is the caller's: `turn` and a `Judge` are
  functions it is given. No API key, no vendor, no bot in here.
- **What could not be read is never a pass.** A turn or a check that throws, and
  a judge with no answer, are `unsure`, and an eval left open exits 2. A green
  exit is recorded as having checked the branch, so exit 0 means it did.
- **Something only one eval needs stays in that eval.** Move it here when a
  second one needs the same thing.

## Commands

```bash
pnpm --filter @oppenheimer/evals-sdk build
pnpm --filter @oppenheimer/evals-sdk test
pnpm --filter @oppenheimer/evals-sdk typecheck
pnpm --filter @oppenheimer/evals-sdk arch
```
