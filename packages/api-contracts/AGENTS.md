# @oppenheimer/api-contracts — Agent Instructions

What the HTTP API answers, as Zod schemas. Read the root
[`CLAUDE.md`](../../CLAUDE.md) first, and [`README.md`](./README.md) for the
exports.

## Rules

- **A schema says what goes over the wire**, and nothing else: no Nest, no
  entity, no rule of the domain. It imports `zod`, `@oppenheimer/shared` and its
  neighbours here.
- **`.meta({ id })` is a public name.** The OpenAPI document and the generated
  client take it, so changing one breaks every client that imports it.
  A schema nested in another that has a name of its own has an `id` too.
- **An instant is a string**: `instantSchema`, never `z.date()`, and a calendar
  day is `calendarDateSchema`.
- **Compose with Zod**: `pageSchema`, `.extend()`, a schema used as a field. No
  builder over it.
- **A nullable field says when it is null** in its `description`
  (`undescribed-null`).
- **A set of values comes from its catalog** in `@oppenheimer/shared`. A value
  stored before its catalog changed is a `z.string()` whose `meta` lists the
  `enum`, with a comment that says so.
- How the API wraps one, and what a description says, is
  [`api-config.md`](../../.agents/rules/api-config.md).
- After a change, run `pnpm generate:api-client` and commit what it writes.

## Commands

```bash
pnpm --filter @oppenheimer/api-contracts build
pnpm --filter @oppenheimer/api-contracts test
pnpm --filter @oppenheimer/api-contracts lint
```
