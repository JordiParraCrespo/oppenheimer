---
name: frontend-audit
description: Audit the web console (apps/web) and the frontend packages (packages/frontend/*) against the frontend architecture, UI and render rules, including re-renders the React Compiler does not prevent. Use when asked to audit, review or health-check the frontend, check that the frontend architecture is being followed, look for unnecessary re-renders or render cost, or when the daily frontend-audit routine fires. Runs the mechanical checks, then reviews what they cannot see, reports findings against a stable rule catalog, and with `--fix` (always in the routine) fixes the ones that are safe to fix in a pull request.
---

# Frontend audit

The frontend rules are `.agents/rules/frontend-architecture.md`,
`.agents/rules/frontend-ui.md` and `.agents/rules/forms.md`. Most of them are
already checked by a script. This audit runs those scripts, then reviews what
no script can see: which clock updates a component, where its state lives, and
what re-renders when that clock ticks. Every finding cites a rule ID from the
catalog below, so a finding can be tracked from one run to the next and the
evals in `scripts/evals/frontend-audit/` can grade it.

## Arguments

- `full`: the whole of `apps/web/src` and `packages/frontend/*/src`.
- `diff --base <ref>`: only the frontend files changed since `<ref>`
  (`git diff --name-only <ref>...HEAD -- apps/web packages/frontend`), plus the
  files that render them or that they render when a finding depends on that.
- `routine`: what the daily routine runs. See **Routine mode** below.
- `--fix`: after the report, fix what Step 3 allows and open a pull request.
  Without it the audit only reports. `routine` implies it.
- `--format json`: end with the JSON block only, no prose report. The evals use this.

With no argument, use `diff --base origin/main` when the branch has changes,
and `full` otherwise.

## Step 1: the mechanical checks

Run each command and record any failure as an `M-*` finding. Do not
re-diagnose a check's failure by hand: quote its output.

| ID | Command |
| --- | --- |
| `M-structure` | `pnpm check:structure` |
| `M-arch` | `pnpm arch` (needs the workspace built; turbo builds it) |
| `M-practices` | `node scripts/checks/repo/practices.mjs` (`pnpm check:practices` without the tests that read the documents and the questions) |
| `M-biome` | `pnpm exec biome lint --error-on-warnings apps/web packages/frontend` |
| `M-design` | `pnpm lint:design` (rules at `warn` are counts to watch, not failures; report a count that went up) |
| `M-compiler` | `pnpm check:compiler` (lists what the React Compiler leaves uncompiled; report a file that is new to the list, and judge each one under `R10`) |
| `M-render` | `pnpm --filter @oppenheimer/web test` and `pnpm --filter @oppenheimer/frontend-web test` (the `*-render.spec.tsx` budgets run in these) |
| `M-bundle` | `pnpm --filter @oppenheimer/web build && pnpm check:bundle` (`full` and `routine` only) |
| `M-evals` | `node scripts/evals/frontend-audit/run.mjs --validate` (`full` only, the routine's Monday run included): a fixture that no longer typechecks against the current code is a finding, since it means the eval has stopped testing this skill |

If `node_modules` is missing, run `pnpm install --frozen-lockfile` first. A
check that cannot run is a finding too (`M-<id>` with `"severity": "info"` and
the reason), never a silent skip.

## Step 2: the review

A script already rejects wrong directories, forbidden imports, any call to
`useEffect`, manual memo imports, nested component definitions, raw
colours, a route file over 120 lines, two components in one app file, a query
a screen holds for one child, a form or a component that calls a hook which
reads, TanStack's own `useQuery` in a package's React
layer, a `refetchInterval` anywhere but the product package's
`live-poll.ts`, React Query imported by a module, a
path into the API client, `providers/` importing more than a module's
`dialogs/`, a unit's private file imported or reading data without
`units.cjs` saying so, and what each file in `scripts/practices/` names. **Do
not report those again**. Report them only when the script missed a case, and
say which script missed it. A hit that a practice's ledger counts was not
missed: it is known, and no new finding.

For each component in scope, answer these questions before you look for rules
to cite:

1. **Which clocks update it?** A clock is anything that causes a re-render: a
   keystroke, a hover, an open/close, a query settling or refetching on focus,
   a websocket or terminal frame, a `setInterval`, a route change, a
   parent's render.
2. **Where does the state for each clock live?** Is that the lowest component
   that reads it?
3. **On each tick, what re-renders, and does any of it not need to?** Count it:
   "every keystroke re-renders 8 rows × 5 cells".
4. **Would the React Compiler prevent it?** Usually it would not, and the
   finding stands. See below.

### What the React Compiler does not fix

The compiler is on in `apps/web` (`react({ compiler: true })` in
`apps/web/vite.config.ts`). `@vitejs/plugin-react` runs the **oxc** port of it
(`oxc-transform-react`), not the Babel plugin, with `panicThreshold: 'none'`:
a function it cannot compile ships as written, and the build prints nothing.
The frontend packages are compiled too: Vite resolves the workspace links to
their real paths, which the plugin's `node_modules` exclusion does not match.
`react-compiler-healthcheck` runs the Babel compiler and misses oxc's
bailouts. `pnpm check:compiler` runs the same transform the build does and
lists them.

The compiler memoises the JSX and values *inside* a component, keyed on their
inputs, so a child whose props did not change is skipped. For state held too
high, that means the cost with the compiler on is the parent's own body plus
every child whose props change on the tick. That is smaller than the cost
without the compiler, but it is not nothing. It cannot:

- **Move state.** When a parent's `setState` fires on a keystroke or a tick,
  the parent re-renders and so does every child whose props changed on that
  tick. State held too high is still too high (`R4`, `R6`).
- **Stabilise what really changes.** A controlled `value` passed to a list, or
  a context value holding a fast clock, changes on every tick, so every reader
  re-renders (`R3`, `R7`).
- **Narrow a subscription.** `useWatch()` without `name`, `watch()`,
  `formState` read at the top of a form, or a query without `select` all
  re-render their component on every change to anything they cover (`R5`).
- **Skip a component it bailed out of.** Mutating props, state or a module
  variable during render, reading or writing `ref.current` during render,
  a conditional hook call, `'use no memo'`, and any `eslint-disable` of
  react-hooks rules make the compiler leave the whole component
  unmemoised, silently (`R10`).
  oxc also bails out on a default parameter that is an arrow function or an
  expression (`filter = (a, b) => …` in a props destructure) and on a `throw`
  inside `try`. `pnpm check:compiler` lists every case.
- **Keep an identity the data source throws away.** The kernel's `useQuery` and
  its twins keep an unchanged row's identity across a refetch or a poll, the
  consumer's entity classes included (`shareEntities`). What goes round them
  does not: `structuralSharing: false`, a `Map` or a `Set` built in a `select`,
  a row written into the cache without `shareEntities`. A getter that builds an
  object (`bot.face`) hands out a new one on every read. Every memo keyed on
  such a value misses (`R12`).
- **Make an impure render correct.** `Date.now()`, `new Date()` or
  `Math.random()` read during render gets cached on the inputs the compiler
  can see, so a relative time stops moving until something unrelated changes.
  That is a correctness bug the compiler introduces (`R13`).

The render budgets (`*-render.spec.tsx`) run with the compiler **off** on
purpose: they measure the component's shape, which is what these rules are
about. A profiler run with the compiler on will not show you any of this.

### The UI pass

The questions above find render cost. Rendering correctly on the design
system is a separate pass, and it gets skipped when the render questions
come up empty, so run it on every file in scope that returns JSX:

1. **Design system first (`U1`).** Read
   `packages/frontend/design-system/web/src/index.ts` in full, then the table
   under "Reach for the design system" in `.agents/rules/frontend-ui.md` and
   the rest of it in `.agents/reference/frontend-ui-catalog.md` (one table
   in two files; `pnpm check:ui-catalog` holds both to the exports). A
   `div` or `p` styled as a callout, an empty state, a status dot, a chip or a
   summary, where the design system ships one, is `U1`. That holds even when
   every class is a token, because `lint:design` only checks the classes, not
   what the markup builds. A `role="alert"` on a hand-built box is the tell.
2. **Every string the user can read goes through `t()` (`U3`).** That
   includes `aria-label`, `placeholder`, `title` and template literals.
3. **Colour outside the linter's reach (`U2`)**, and **forms (`U4`)**.
4. **Compose, don't configure (`U6`).** Read every new or changed
   component's props, in the app, the kit and the design system alike. A
   `ReactNode` inside an object prop (`empty={{ when, show }}`), a
   `renderX` prop that receives nothing, a boolean that switches what the
   component draws (`compact`, `showActions`, `isEditing`), or parts of one
   compound wired together by props the caller threads, is `U6`: name the
   slots the caller should compose instead. Not `U6`: a boolean that reports
   the state of the same thing (`pending`, `disabled`, `open`), and a function
   child or render prop that hands down what the caller does not have
   (`QueryState.Error`'s failure and retry, the row that `SettingsSidebar`
   hands to `renderCount`).
   A component that draws a read's loading and failure without `QueryState`,
   or reads through `useQuery` where a `useSuspense…` hook would draw it, is
   `U1`.
5. **A placeholder has the shape of what replaces it (`U7`).** For every
   new or changed `QueryState.Pending`, and every `*Skeleton` component it
   renders, put the placeholder beside the `Data` child it stands for and
   compare them part by part. `U7` when the placeholder: is drawn outside the
   container the data renders in (a bare block where the data sits in a
   `Card`, a `Panel`, a table, a settings group); draws as bars what is
   static in the loaded view (column heads, section titles, a page title that
   reads only the URL); leaves out a region the loaded view has (a rail, a
   tree, a header), so it pops in; stands a row or line at a height the real
   one does not have; or shows a value the data has not given (`?? 0`, `—`,
   "none" in a count, a total or a wait while the read is pending). Name the
   container to draw in and the parts to write for real. `pnpm
   check:structure` already fails a slot that is only a slab (`M-structure`);
   `U7` is what that tripwire cannot see, such as a `*Skeleton` component that
   is a slab in a file of its own. Not `U7`: a list placeholder with a
   different row count than today's data, a description's line count, and a
   pane that says `A block stands in here: <why>` with a true why.

### Evidence bar

Report a finding only when you can state all four of: the clock, where its
state lives, what re-renders on each tick (with a count where you can get one),
and the fix. "This could re-render" is not a finding. If a code comment
already argues for the shape (the rules name several deliberate exceptions,
such as the open state of a dialog that a row's menu opens, which lives in the
row), weigh the argument. Report it only if the argument is wrong, and say why.

Prefer a missed finding to a wrong one. Each finding carries `confidence`
(`high` or `medium`); drop anything lower.

## Step 3: the fixes (`--fix` and `routine` only)

Fix the findings of this run that meet all of these, and leave the rest
reported:

- `confidence` is `high` and `severity` is not `info`.
- The rule is one whose fix is local: `M-biome`, `M-structure` (a file in
  the wrong place in its module or a route over the cap), `M-practices` (a hit
  whose `fix` stays in the file), `R2`, `R3`, `R4`, `R5`, `R8`, `R9`, `R10`,
  `R12`, `R13`, `U1`, `U2`, `U3`, or `R11` when the fix is a new
  `*-render.spec.tsx` modelled on an existing one. Everything else
  (`P*`, `R1`, `R6`, `R7`, `R14`, `U4`, `U5`, `U6`, `U7`, `M-arch`, `M-design`,
  `M-compiler`, `M-render`, `M-bundle`) moves code between packages, reshapes
  a component's props, splits a component, changes a budget or needs a new
  e2e spec or a placeholder redrawn and photographed: a person decides those.
- The fix stays inside `apps/web`, `packages/frontend/*`,
  `packages/translations` and the practices' ledgers, changes no URL, no
  public export of a package, no API call, and no render budget's number. A
  `U3` fix adds the key to every locale; a locale you cannot translate with
  confidence keeps the finding open instead.
- The finding is not in a file an open pull request already changes (a
  person is working there), and no earlier fix pull request for the same
  fingerprint was closed without merging (a person said no; say so in the
  report instead).

How:

1. Fix one finding at a time, the smallest change that removes it, following
   the rule the finding cites. Do not refactor around it, and do not fix a
   neighbour the audit did not report.
2. After the fixes, run every Step 1 check again, plus
   `pnpm --filter @oppenheimer/web exec tsc -b` (and `typecheck` in each
   frontend package you touched). A fix that makes any check fail that passed before,
   or that you cannot get green, is reverted and its finding stays open with
   the reason. Never loosen a check, a budget or a rule to get green. A fix
   that took out a hit which a practice's ledger counts fails `M-practices`
   until `node scripts/checks/repo/practices.mjs --shrink` has lowered the ledger:
   commit it with the fix.
3. Re-run Step 2 on the files you changed. A fix that brings in a new finding
   is reverted.
4. When at least one fix survives, have the fixes reviewed (`/practice-review`),
   then go by "The order" in `/steward`, which ends in a push on a green
   `pnpm ci:local`. Commit on a branch `frontend-audit/fix-<YYYY-MM-DD>` from
   the audited `HEAD`, one conventional commit per rule
   (`fix(web): <rule> — <what>`, scope the package touched), and open one pull
   request, ready for review, titled "Frontend audit fixes <YYYY-MM-DD>". Its
   body lists each fix by fingerprint with the finding's summary, the checks you
   ran and their results, and the findings you left for a person and why. If an
   earlier `frontend-audit/fix-*` pull request is still open, push to its branch
   instead (merging the default branch into it first) and update its body,
   so there is only ever one.
5. With nothing left to fix, push nothing and open nothing.

A fixed finding stays in the report and the JSON block with
`"fixed": "<pull request URL>"`. It is resolved only when a later run no
longer finds it on the default branch.

## Rule catalog

IDs are stable. Add new ones at the end and never renumber them, because the
tracking issue and the evals key on them.

| ID | Rule | Source |
| --- | --- | --- |
| `P1` | Placement: logic in the kit, UI in a product package, a kit concern that needs a product hook | frontend-architecture.md "Placement" |
| `P2` | A module named after a screen rather than a domain module | "A module is named after a domain module" |
| `P3` | A helper written a second time instead of promoted to the kit | "Imports flow one way", "Patterns agents get wrong" |
| `P4` | A route file doing more than compose: logic, queries or JSX beyond mounting a screen | "Imports flow one way" |
| `R1` | A query subscribed to above the component that renders its result, held for one child | "Fetch in the component that renders the result" |
| `R2` | A prop a component only forwards and never reads | same |
| `R3` | A live input value reaching a component that renders a list | "A live input value is never a prop…" |
| `R4` | State held above the lowest component that reads it | "State lives in the lowest component that reads it" |
| `R5` | A subscription wider than its reader: page-level `useWatch`/`watch`/`formState`, a query without `select` whose rows read one field | "Subscribe at the leaf" |
| `R6` | One component owning jobs on different clocks, so each clock redraws the others | "A component owns one job" |
| `R7` | A context whose value mixes change rates, or changes identity on every render | "Contexts split by change rate" |
| `R8` | A collection or `Map` rebuilt each render and passed to many children or a column factory | "Patterns agents get wrong" |
| `R9` | A shared effect hook (`useOncePer`, `useSubscription`…) that derives state, resets on a prop change, chains updates, fetches or stores what a setter could | "No effects" |
| `R10` | Code the React Compiler bails out of or never compiles, on a clock that matters | this skill, "What the React Compiler does not fix" |
| `R11` | A component with a fast clock (typing, a stream, a timer, a list of more than a few rows) and no `*-render.spec.tsx`, or a budget that misses one of its clocks | "A component whose cost is the point gets a render budget" |
| `R12` | Query data that loses its identity on every refetch or poll (`structuralSharing: false`, a `Map` or `Set` built in a `select`, a getter that builds a new object), under a component that renders a list or sits on a poll | this skill, "What the React Compiler does not fix" |
| `R13` | A render that reads the clock or randomness, which the compiler then caches | same |
| `R14` | A `LIVE_POLL` entry whose hidden-tab behaviour disagrees with what it watches: a poll that never settles kept running on a hidden tab, or one that watches something finish paused there (the script sees where an interval is set, not what it watches) | frontend-architecture.md "Polling is one policy" |
| `U1` | Hand-built markup where the design system ships the component | frontend-ui.md "Reach for the design system" |
| `U2` | A colour outside the token vocabulary that the linter did not catch (an inline `style`, a shadcn alias that `forbidden-class` does not name) | "One colour vocabulary" |
| `U3` | A user-visible string not going through `t()` | "Translate everything the user can read" |
| `U4` | A form not built as React Hook Form over a shared Zod schema, or a form that fetches | forms.md, frontend-architecture.md "A module holds units" |
| `U5` | A screen wired to the API with no spec in `e2e/tests/web/` | "Every product surface gets an end-to-end spec" |
| `U6` | A component configured where it should compose: a `ReactNode` in an object prop, a `renderX` prop that hands down nothing, a boolean that switches what it draws, or a compound's parts wired by threaded props | frontend-ui.md "Compose, don't configure" |
| `U7` | A loading placeholder without the shape of what replaces it: outside the data's container, static labels drawn as bars, a region of the loaded view missing, a row or line at the wrong height, or a value (`0`, `—`) the data has not given | frontend-ui.md "A placeholder has the shape of what replaces it" |
| `M-*` | A mechanical check failed | Step 1 |

A rule that seems wrong or unenforceable as written is not a finding against
the code. List it under **Rules to revisit** in the report.

## Output

A short report, in this order:

1. **Checks**: one line per `M-*` check: pass, fail, or could not run.
2. **Findings**, highest cost first. For each: ID, `file:line`, one sentence
   on the clock and what it re-renders or breaks, and the fix.
3. **Rules to revisit**, if any.

Then a fenced `json` block. It is the machine-readable result, and it is always
the last thing in the output:

```json
{
  "mode": "full | diff | routine",
  "base": "<sha or null>",
  "head": "<sha>",
  "checks": { "M-structure": "pass | fail | skipped", "...": "..." },
  "findings": [
    {
      "rule": "R4",
      "file": "apps/web/src/sessions/sessions-sidebar/sessions-sidebar.tsx",
      "line": 88,
      "symbol": "SessionsSidebar",
      "severity": "high | medium | low | info",
      "confidence": "high | medium",
      "clock": "keystroke in the filter search",
      "compiler": "does-not-prevent | reduces | prevents",
      "summary": "One sentence.",
      "fix": "One sentence."
    }
  ]
}
```

`compiler` says what the React Compiler does about the cost: `does-not-prevent`
(the cost is the same with it on), `reduces` (it skips the children whose props
are stable, but the component itself still re-renders on the clock), or
`prevents` (a rule break the compiler happens to make free, which is still a
finding, at `low`, because the compiler bails out silently and the next edit
can bring the cost back).

With `--fix`, a finding the run fixed also carries `"fixed": "<pull request
URL>"`, and one left alone that Step 3 would otherwise have taken carries
`"not_fixed": "<why>"`.

A finding's fingerprint is `rule:file:symbol`. Keep `symbol` the component or
function name, not a line number, so the finding survives an edit above it.

Severity: `high` is a check failing, or a re-render of a list or of a whole
screen on a fast clock. `medium` is a real rule break with a bounded cost.
`low` is a rule break with no measurable cost today.

## Routine mode

The daily routine runs `/frontend-audit routine` in a fresh cloud session on
the default branch. In this mode:

1. Find the open GitHub issue labelled `frontend-audit`. Its body ends with
   `<!-- frontend-audit: last-sha=<sha> -->`. If there is no issue, create
   one titled "Frontend audit" with that label.
2. Scope: `full` on Mondays, when there is no `last-sha`, or when `last-sha`
   is no longer an ancestor of `HEAD`. On other days, `diff --base <last-sha>`.
   When nothing under `apps/web` or `packages/frontend` changed since
   `last-sha`, run only Step 1.
3. Run Step 3 on the findings, open and new, whose file this run's scope
   covers. The fix pull request is the only thing the routine pushes: never
   push to the default branch, never merge, never approve.
4. Rewrite the issue body: the check table, the open findings grouped by
   rule (a finding from an earlier run stays open until a run whose scope
   covers its file no longer finds it on the default branch), each marked
   with the fix pull request that addresses it or the reason it was left for
   a person, and the new `last-sha` marker.
5. Add a comment only when something changed: new findings, resolved ones, a
   check that changed state, or a fix pull request opened or updated. List
   them by fingerprint and link the pull request. No comment on a quiet day.
6. Answer the open fix pull request, after steps 3 to 5, on every run:
   see **Answering the fix pull request** below.

### Answering the fix pull request

When a `frontend-audit/fix-*` pull request is open (the one this run pushed
to, or one an earlier run opened), read its review threads, its reviews and
its conversation comments on the current head. Review bots post minutes
after a push, so a run usually answers the comments the previous run's push
drew. Skip a comment that echoes the routine's own reply.

First pass, the review threads whose last comment is not the routine's (a
person's changes-requested review is answered the same way):

| The comment asks for | Do | The thread |
| --- | --- | --- |
| A fix Step 3's constraints allow: a file the pull request already changes, a local change, a failure path you can trace from a real caller | Make it on the pull request's branch, run the Step 3 checks, commit by path, run `pnpm ci:local` (it refuses a dirty worktree), push, reply naming the commit | Resolve |
| Anything else: deliberate, a guard the types need, outside Step 3's scope | Reply once with why it stays. When the reason is a change a person has to make, add it to the issue: a finding, or a line under **Rules to revisit** | Resolve |
| A security finding | Reply as above | Leave open for a person |
| A question | Answer it from the diff | Resolve |

Second pass, the conversation comments not yet answered by the routine:
handle each the same way, but reply with a conversation comment quoting it;
there is no thread to resolve.

Then:

- Bring the default branch in (a merge commit) when the pull request has a
  merge conflict.
- When `ci:local` fails in code the pull request does not touch, re-run it
  once; a second failure is real, and the reply says what is failing.
- Rewrite the pull request body's single **Review status** section (one
  line per thread or comment answered on the current head, and what
  happened to it) and its `ci:local` report. Do not append a section per
  round.
- Leave a changes-requested review for its author to dismiss. The routine
  never approves or merges its own pull request.
