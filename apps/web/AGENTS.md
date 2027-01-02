# @oppenheimer/web — Agent Instructions

> Read the root [`CLAUDE.md`](../../CLAUDE.md) first for repo-wide conventions,
> and [`ARCHITECTURE.md`](./ARCHITECTURE.md) for this app's layers.

## Stack

- Vite SPA + TanStack Router (file routes in `src/routes/`; `src/routeTree.gen.ts`
  is generated — never edit it) + TanStack Query persisted to `localStorage`
- Tailwind v4 + `@oppenheimer/design-system-web`; shared web glue from `@oppenheimer/frontend-web`
- react-i18next; import locale metadata from `@oppenheimer/translations/locales` and
  catalogs from `@oppenheimer/translations/lazy`, never the package root
- React Hook Form + `useZodResolver` over schemas from `@oppenheimer/shared/schemas/*`
- Config from the **root `.env`** via `import.meta.env` (`envDir` in
  `vite.config.ts` points at the repo root; a `.env` here is not read)

## Before you change what a person sees

Use the `interface-design` skill: list the screen's states and its words
before the markup, and check the diff against its list before you commit.
What it catches most:

- every state drawn, not only the one asked about: first use, emptied,
  filtered to nothing, loading, failed, not allowed. Changing one must not
  worsen another: an explanation written for someone new is not shown to
  someone who just finished their work there (they get a short line);
- a disabled or refused control says why **and** gives the next step as an
  instruction the person can follow ("Reconnect GitHub in Settings",
  "Ask the owner for access"), in visible text; a reason alone is not enough;
- an empty search shows the query and a way out; each result highlights the
  characters that matched (wrap them in `<mark>`), so the person sees why;
- buttons name their result; no "Please", "Oops", "Click", "Learn more";
- no decoration nothing drives (eyebrows, emoji, badges, gradients, arrows);
- a badge only on the row that is the exception; the normal state is muted
  text or nothing;
- a row that opens something opens from anywhere on it, never only from a
  small "View" button;
- a dialog never opens another over itself: pick inline, and a delete closes
  the form into its confirm;
- before committing, take away what the task does not need: greetings, summary
  tiles, filters nobody asked for, helpers that repeat the label.

The standard is [`.agents/rules/interface-design.md`](../../.agents/rules/interface-design.md).

## Where code goes

A module is `src/<module>/`, its files grouped by the view that owns them
([`ARCHITECTURE.md`](./ARCHITECTURE.md), "A module in the unit layout"). When
the list below does not settle it, "Where a new file goes" there does.

- A screen → `src/<module>/screens/`, mounted by a route under 120 lines.
- A table → its folder in `src/<module>/tables/`, rows and facets beside the entry.
- A dialog → `src/<module>/dialogs/`, one per unit, owning its mutation.
- A pane or a control that a route or several units mount → its folder at the
  module's root, `src/<module>/<unit>/<unit>.tsx`.
- A form → the dialog or screen that uses it; `src/<module>/forms/` when several
  do (props in, `onSubmit` out; never fetches).
- A hook → a `hooks/`, a plain helper → a `lib/`: the unit's own, or the
  module's when several units use it.
- A helper or component a second module wants → `@oppenheimer/frontend-web`, not a
  second copy and not `src/lib/` (that holds only configuration: `oppenheimer.ts`,
  `auth-client.ts`, `nav.ts`, and `console.ts`, which names the console's dialogs
  and lists for the kit's generic `createDialogSlot`; `pnpm check:structure` holds the list).
- Logic — entities, repositories, query hooks → `@oppenheimer/frontend-consumer` or
  `@oppenheimer/frontend-core`.

## Telling the user something worked, or didn't

- **A failure stays on screen**: `<ErrorAlert>` from `@oppenheimer/frontend-web`
  next to what failed. Never a toast — a faded submission error cannot be re-read.
- **A success is transient**: `notifySuccess()` from `@oppenheimer/frontend-web`
  (not `toast` directly, and never `sonner`), copy under `toasts.*`, and only
  when the result is easy to miss. When to toast and when not to is
  `.agents/rules/frontend-ui.md`.
- Field validation is neither: `Field` + `FieldError`.
- `<Toaster />` is mounted once in `src/app.tsx` and handed the app's own
  `theme`, because the design system's `Toaster` reads `next-themes` and this
  app does not run it — left alone it follows `prefers-color-scheme` and
  disagrees with the theme toggle.

## While a read loads

- **A placeholder has the shape of what replaces it.** `QueryState.Pending`
  draws a `<view>-skeleton.tsx` kept beside the view: the data's own
  container, static labels written, a bar per line at the line's height, and
  never a `0` for a count not given. GitHub analytics
  (`src/pull-requests/screens/pull-request-analytics/`) is the reference; the
  rule is `.agents/rules/frontend-ui.md`, "A placeholder has the shape of what
  replaces it".
- `pnpm check:structure` fails a slab (a `Skeleton` 64px tall or more, or
  one that fills its frame) wherever it is drawn, unless a
  `{/* A block stands in here: <why> */}` above it says it really is one
  block. `/frontend-audit` reports the rest as `U7`.
- A placeholder is heard once, app-wide: `QueryState.Pending` and the kit's
  `<LoadingStatus />` count themselves into `LoadingAnnouncer` (`app.tsx`).
- A change to a placeholder is a visual change: photograph it held beside
  its loaded page (`/local-stack`).

## Before pushing

```bash
pnpm --filter @oppenheimer/web lint
pnpm --filter @oppenheimer/web test
pnpm --filter @oppenheimer/web arch
pnpm check:structure
pnpm check:practices              # the written rules a script can see
pnpm check:bundle                 # after pnpm --filter @oppenheimer/web build
pnpm --filter @oppenheimer/e2e e2e:web  # a screen wired to the API gets a spec in e2e/tests/web/
```

- The critical path is budgeted: `pnpm check:bundle` fails past the number
  in `scripts/checks/frontend/bundle-size.mjs`. Raise a budget only deliberately, in
  its own diff.

## Serving

Compression, cache headers and the Content-Security-Policy live in
`nginx.conf`. A new third-party origin goes in `CSP_CONNECT_ORIGINS`, and in `CSP_SCRIPT_ORIGINS` only if it serves script the console runs; anything
the browser must run before React is a file in `public/`, because the policy
admits no inline script.

## Sign-up

Sign-up creates the account and its personal workspace in one go.
The `/onboarding` screen is only the
recovery path for an account that ended up with no workspace. Only
`/register` passes the social `sign-up` intent, and `/desktop-sign-in` for the
desktop app.

## Patterns agents get wrong

- Naming a module after the page (`settings`, `console`) instead of the domain
  module it renders. The session list beside the rail is
  `sessions/sessions-sidebar/sessions-sidebar.tsx`, because what it lists is
  sessions; the shell around it is the kit's.
- Building a screen this console does not have. There is no profile page
  inside the console and no settings pane in it: Settings is its own chrome
  beside the console (`routes/_authenticated/settings.tsx`), and its pages
  belong to the modules they render (`profile`, `hosts`). The console
  pairs a machine in a dialog, `hosts/dialogs/add-host.tsx`, from the
  composer's host chip; the one pairing page, `AddHostScreen`, is Settings'
  own at `/settings/hosts/new`. New project, Project settings and the
  automation editor are dialogs too, not pages.
  Plan's task,
  milestone and Start session dialogs open from the address (`?task=`, `?start=`)
  so each is a link someone can send.
- Putting `useWatch` or a query in the page and threading the value down.
  Subscribe at the leaf — `src/projects/dialogs/project/project-editor/project-save-button.tsx`
  for a form value, `src/sessions/session-pane/session-pane.tsx` for a query:
  the route and the screen compose, and the pane that branches on a session's
  state is the one that asks for it. `pnpm check:structure` fails a query whose
  result goes to one child alone; a prop that is only forwarded is the
  reviewer's to find (`/frontend-audit`'s `R2`).
- A grey slab of a guessed height in `QueryState.Pending`, or a `?? 0` count
  while the read is pending: the page jumps, or says "none", before the data
  lands.
- Hand-rolling an error callout while the kit's `ErrorAlert` and the design
  system's `Alert` sit exported. Read
  `packages/frontend/design-system/web/src/index.ts` before styling a `div`.
- A spec that redefines `window.location` or reaches for a Node global jsdom
  lacks (`ReadableStream`): the unit tests run on the `vmThreads` pool, where
  neither works. Mock the kit's `leaveFor`; a spec with no DOM runs under
  `// @vitest-environment node`.

Placement is [`.agents/rules/frontend-architecture.md`](../../.agents/rules/frontend-architecture.md);
what the markup looks like is [`.agents/rules/frontend-ui.md`](../../.agents/rules/frontend-ui.md).
