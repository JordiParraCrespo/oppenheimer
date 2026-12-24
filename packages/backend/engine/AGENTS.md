# @oppenheimer/backend-engine — Agent Instructions

A re-export of [`@oppenheimer/agents-sdk`](../../agents-sdk/AGENTS.md), kept so
code written against this name still works. No logic goes here: the loop, the
providers and the transport are changed in `packages/agents-sdk`.

> Read the root [`CLAUDE.md`](../../../CLAUDE.md) and
> [`.agents/rules/backend-packages.md`](../../../.agents/rules/backend-packages.md).

- `src/index.ts` names each export, so a new one in the SDK does not appear
  here by itself. It gets no new names.
- `src/__tests__/compatibility.spec.ts` fails if a value it exported is gone or
  is a copy.

## Commands

```bash
pnpm --filter @oppenheimer/backend-engine build
pnpm --filter @oppenheimer/backend-engine test
pnpm --filter @oppenheimer/backend-engine arch
```
