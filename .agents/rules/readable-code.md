---
paths:
  - "apps/**/*.{ts,tsx}"
  - "packages/**/*.{ts,tsx}"
  - "scripts/**/*.mjs"
---

# Readable Code

Someone who did not write it should understand it on the first read. No check
holds most of this, and older code breaks some of it: follow the rule, not the
neighbour.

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

## Closed sets

- **A set of values more than one file uses is one `as const` catalog, and its
  type is derived from it.** The schema, the response's enum and the console
  import it; nobody types the union again. A union private to one file is fine.

## Files and functions

- **A file has one job and its name says it.** A file that collects redaction,
  failures and steering for one caller is three files.
- **A function's name says what it does.** If it needs a comment to say so,
  rename it.

## Comments

- **A comment says what the code cannot**: a reason, a unit, an ordering, a
  constraint from elsewhere. One that restates the line, narrates the change or
  sends the reader to a document is not written.

## Reuse

- **Search before writing a helper** (`packages/shared`, `packages/math`,
  `packages/backend/core`, the owning module). The second copy of a rounding,
  a hash or a date rule is the moment to share the first.
