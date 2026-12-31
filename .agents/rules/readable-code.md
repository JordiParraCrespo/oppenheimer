---
paths:
  - "apps/**/*.{ts,tsx}"
  - "packages/**/*.{ts,tsx}"
  - "scripts/**/*.mjs"
---

# Readable Code

Someone who did not write it should understand it on the first read.
`pnpm check:practices` holds most of this in new code and lists the older code
that breaks it: follow the rule, not the neighbour.

## Branches

- **Never put a ternary inside a ternary**, in code or in JSX. One ternary
  picks between two values. For more, return early from a named function, use
  a `switch`, or look the value up in a table that fails to compile when a
  case is missing: `{ … } satisfies Record<AutomationStatus, string>`.

## Values

- **A number or text that carries a decision has a name with its unit, and is
  written once.** `REMINDER_LEAD_DAYS`, not `7` or `604_800_000`.
- **It lives with its owner, not at the top of the file that needed it**: what
  a deployment tunes is config, a limit a client also needs is in
  `packages/shared`, a product rule is in its domain policy. Only a detail with
  one reader stays beside that reader.
- **A sentence that states a limit takes it from the constant**: a template in
  code, `{{max}}` in a translation.

## Closed sets

- **A set of values more than one file uses is one `as const` catalog, and its
  type is derived from it.** The schema, the response's enum and the console
  import it; nobody types the union again. An entity's CHECK is built from it too,
  as in `ci-finding.orm-entity.ts`. A union private to one file is fine.

## Types

- **A type is proven, not claimed**: no `any`, no `!`, no cast through `unknown` or
  to `never`, no `{} as X`. JSON is `unknown` until one place narrows it.
- **The id of an account, workspace, project, bot, work session, host, automation
  or task has its own type** in `apps/api` (`UserId`, `BotId`, from
  `packages/shared/src/schemas/ids.ts`), so one kind cannot be passed for another.
  A string becomes one by its schema (`botIdSchema`), at a route or a column, or
  from `newId()`; one read back from what we stored, by a guard of
  `auth/domain/stored-id.policy.ts`; one of Better Auth's, by `userIdOf` or
  `organizationIdOf`; in a spec or an eval, `testId('bot-1')`. Our other ids, and
  an id another system gave, stay a `string`.

## Files and functions

- **A file has one job and its name says it.** A file that collects redaction,
  failures and steering for one caller is three files.
- **A function's name says what it does.** If it needs a comment to say so,
  rename it.

## Comments

- **A comment says what the code cannot**: a reason, a unit, an ordering, a
  constraint from elsewhere. One that restates the line, narrates the change or
  sends the reader to a document is not written.
- **It stays on what it describes, and names only what exists.** New code goes above
  or below the two, and a rename reaches every comment that says the old name.

## Reuse

- **Search before writing a helper** (`packages/shared`, `packages/math`,
  `packages/backend/core`, the owning module). The second copy of a rounding, a
  hash, a date rule or a pattern is the moment to share the first. A body out of
  another system is read with `@oppenheimer/shared/json`.
- **A dependency is added for what ours and the platform cannot do**, and for
  nothing else.
