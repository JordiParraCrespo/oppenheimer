---
paths:
  - "apps/web/**/*"
  - "packages/frontend/**/*"
---

# Frontend Architecture Rules

Where a thing goes on the frontend, and what it may import. Most rules here are
checked, and `apps/web/ARCHITECTURE.md`, "Which check holds each rule", says by
what: dependency-cruiser (`pnpm arch`) for imports, `pnpm check:structure` for
names, shapes, effects and where a query is subscribed to, `pnpm check:practices`
for a record's rule that two places decide, a class member that only specs read
and state that an effect sets as it runs, Biome for memo and, through its plugins,
for query keys, `skipToken` and mutation cache updates
([`query-keys.md`](../../apps/docs/docs/architecture/query-keys.md)),
`pnpm check:unused` for code nothing reaches, and a `*-render.spec.tsx` for what
a component costs. A fresh reviewer is asked about the rest:
`node scripts/checks/repo/rules-held.mjs .agents/rules/frontend-architecture.md` says what
holds each. The hook `.agents/hooks/arch-check.sh` runs the first three when a turn
ends with something they read not committed yet; `pnpm ci:local` runs them all.
The layer model and the cookbooks are in
[`packages/frontend/ARCHITECTURE.md`](../../packages/frontend/ARCHITECTURE.md)
and `apps/web/ARCHITECTURE.md`; `/scaffold-feature` produces the shape.

Each rule below was written after finding the thing it forbids in a project
built from this starter.

## Placement: four questions, in order

| Question | Answer | Goes in |
| --- | --- | --- |
| Is it logic (an entity, a repository, a service, a query hook)? | kernel: session, users, settings, anything any app needs | `packages/frontend/core` |
| | the product's domain and its account chrome | `packages/frontend/consumer` |
| Is it UI or platform glue below the routes that needs no product hook? | | `packages/frontend/web` |
| Is it a design-system primitive? | | `packages/frontend/design-system/web` |
| Everything else | | a unit of a module, `apps/web/src/<module>/` |

Deciding something about a record (is it low, is it over, may it be sent) is logic,
however short: one line of it in a unit is the copy the next screen writes again.

Two cells are never filled: logic in the platform kit (it would be tied to one
platform) and UI in a product package (it would need `react-dom`).
When something seems to need one of them it is two things glued together: the
hook goes down to a product package, the component sideways to the kit.

## A module is named after a domain module

`apps/web/src/<module>/` takes its name from a module of `packages/frontend/core`
or of the app's product package, or from the app's short allowlist
(`public` in `apps/web`: pages that render no entity). Never after a screen: `settings/` held
`api-tokens` and `organizations`, `team/` held `roles`, `chat/` was
`conversations`, and every one of those cost an agent a search. If the domain
module does not exist, add it to the product package first; the domain leads.

## A module holds units, and what they share

```
src/<module>/
├── screens/      # what a route mounts
├── tables/       # a folder per table; the files beside them are the parts tables share
├── dialogs/      # one dialog per unit, owns its mutation
├── forms/        # a form several units use: React Hook Form over a shared Zod schema; never fetches
├── <unit>/       # a pane or a control outside those families: <unit>/<unit>.tsx
├── components/   # entity UI several units use; props only; never fetches
├── hooks/        # use-*.ts several units use; queries + UI state
├── lib/          # types, mappers, search schemas; no JSX
└── __tests__/
```

A unit is what a person sees and what only it uses: one file in a family, or a
folder entered through the file with its name, with its rows and parts beside
the entry, its own `hooks/` and `lib/`, and units inside it. Grouping by kind
instead put one table's rows, hooks and types in four directories, among
everyone else's.

- What one unit uses lives in it; what several use is in the module's
  `components/`, `hooks/`, `lib/` or `forms/`. A form one dialog uses sits in
  that dialog.
- A unit at the module's root is always a folder, and so is a table; a module
  root holds no loose file. A dialog lives in `dialogs/` even with one opener
  (`pnpm check:structure`), unless it is a private step of another dialog, and
  owns its mutation; the opener only renders it by name.
- A hook is always in a `hooks/` and a plain `.ts` always in a `lib/`, even a
  single one. A search schema a route validates stays in the module's `lib/`
  unless a unit already exposes it.
- No ternary inside another: return each case early from a named function (in
  `lib/` when it carries a rule), or read it off a record keyed by the state. One
  inside a branch's own markup stands alone. `pnpm check:practices`
  (`nested-ternary`) refuses it in the whole repository.
- One hook per interaction: its related state and actions together,
  calculations in plain functions, with no cap on number or length.
- No `index.ts` inside a module. A route imports the screen by its path. A
  barrel that re-exported twenty-five symbols protected nothing and cost Vite
  a chunk.
- Filenames are kebab-case. `apps/web/ARCHITECTURE.md` has the table of what
  may read, the questions that place a new file, one screen explained file by
  file, and which check holds each rule.

`pnpm check:structure` fails a file that is not what its directory says, in the
console and in the phone app, which keeps `features/<module>/<kind>/`
(`apps/mobile/ARCHITECTURE.md`).

## Imports flow one way

```
design system ─► platform kit ─► modules ─► routes
shared ─► core ─► consumer ─► apps/web
```

- `src/<a>/` never imports `src/<b>/` (`modules-are-islands`). Forty-one such
  imports grew in one project before anyone noticed. What two modules need
  moves to the kit when the second consumer appears, never before.
- Outside a folder unit, only its entry and `<name>-skeleton` are imported
  (`private-to-<unit>`); inside it, only the entry and its hooks import
  `@oppenheimer/frontend-*/react` or `@tanstack/react-router`
  (`reads-in-<unit>`). What a unit needs beyond that it declares in
  `apps/web/units.cjs` (`exposes`, `reads`).
- A module's `forms/`, `components/` and the parts its tables share import
  neither, nor a unit, which reads by itself (`module-components-stay-pure`),
  nor call a hook of the module or the kit that reads (`pnpm check:structure`).
  The unit that uses them fetches and passes the result down.
- A `lib/`, the module's or a unit's, imports neither
  (`module-lib-stays-pure`): a function there is handed what it works on.
- A route file composes: it mounts screens and other units, reads a search
  schema, and stays under 120 lines. A 680-line route was a page that had moved
  in.
- The kernel never imports the product package, and the kit imports only the
  kernel. `pnpm arch` fails either way.
- A module never imports React Query or the API client outside its tests
  (`modules-query-through-the-product`); it reads and writes through the
  product package's hooks.
- `src/providers/` imports a module's `dialogs/` and nothing else of it
  (`providers-mount-module-dialogs`). A module imports no route and no provider
  (`modules-below-routes`), and the app's `src/lib/` none of the three
  (`app-lib-below-modules`).
- The kit is imported by its package name (`@oppenheimer/frontend-web`), never by a
  path into its `src/`.
- The API is called through `@oppenheimer/api-client`'s root (`heyApiSdk`),
  from a product package's repository, never a path into the client's `src/`
  (`one-api-client`). A function is named after the API slice's use case
  (`FindHostsHttpController` is `findHosts`); the API's operation-id factory
  refuses two handlers on one name, so there is never a `list2` to guess at.
- An app never keeps a file the kit ships. `pnpm check:structure` compares
  basenames; the fix is to import it.

## The kit is concerns, not kinds, at its top level

`packages/frontend/web/src/<concern>/<kind>/` — `shell`, `auth`,
`layout`, `forms`, `chat` and the others in the table of the kit's
`ARCHITECTURE.md`. A concern is named after what it does, never after a product
module. Each
concern has an `index.ts`; a concern imports another only through it. The
concerns are layered (leaves → middle → top) and `pnpm arch` holds the order;
`pnpm check:structure` holds their kinds and that `index.ts`.
A concern that needs a product hook belongs to a module of the app, not the
kit.

## Render rules

Placement is checked by every rule above this heading. These are about what a
component *does*. They were prose, and unchecked, and broken in two different
apps by code that satisfied every other rule in this file — so two things check
them now: `pnpm check:structure` reads where a query is subscribed to, and a
`*-render.spec.tsx` measures what a component costs.

A cost rule is not a size rule. This section briefly carried a line cap per kind
and it was the wrong check: a panel that owns the query, the column factory,
six dialogs and the row menu passes at 149 lines, and what the cap actually
produced was files split to land under it. If a component is doing two jobs,
name the jobs and split *those*.

- **Fetch in the component that renders the result, not the one that owns the
  layout.** The entry of any unit may call a query hook, a unit inside a screen
  included, so "the unit above fetches and passes down" does not mean the screen. A query
  a screen subscribes to only so that one sibling below it can render the
  result belongs to that sibling: make it a unit of its own, or list it under
  `reads` when it needs no other file.

  The API keys page was the worked example. It is gone, but its shape is why
  this rule exists: one screen held the token list *and* the permission catalog for
  a card and a table below it, and passed the card three props it forwarded
  straight to the form and read none of — so every settle of the token list, a
  create, a revoke, a window refocus, went through the create form and the
  picker beside it. What stands in the console now is the same rule from the
  other side: `SessionPane` subscribes to the session it branches on and
  every branch below it renders that one result, and `SessionsSidebarBody`
  subscribes to the list because it draws the rows. Two siblings genuinely
  sharing one result passes; a query a screen holds for one sibling does not,
  and `pnpm check:structure` fails it. Four things are a reviewer's to find: a
  screen that waits on the value itself (`if (!rows) return <RowsSkeleton />`),
  which no script can tell from its answer to a record that is not there; one
  that takes the query apart, and draws its wait or its failure or makes a list
  of a part of it first; one that hands on nothing of the query but what it
  made of it first (`const rows = byName(hosts.data)`); and a prop that a
  component only forwards (`/frontend-audit`'s `R2`).

- **A live input value is never a prop of a component that renders a list.**
  What a reader is typing is the field's state until it settles. Hand the list
  the settled value.

  The kit's `DataTable` (deleted since, unmounted) took `search.value` as a
  controlled prop, so every character re-rendered the header, all eight rows,
  forty cells, eight row menus and the pager — for a query that was debounced
  anyway and had not been asked yet, and through a render-phase `setSelection`
  that ran again each time. The fix was a search field that kept the half-typed
  word and called `onChange` once per burst. Copy that shape: state in the
  field, debounce on the way out, settled value on the way back down.

- **State lives in the lowest component that reads it.** A toggle belongs to
  the input, an open menu to the row, a draft to the field. A page holds only
  what two siblings share. A list's highlight, cursor or pick lives in a
  component around the rows, so moving it redraws neither the query's owner nor
  the filters and the pager. The exception worth knowing: a dialog opened from a
  row's menu cannot own its own open state, because the menu's content
  unmounts when the popup closes. The row holds it, or the list
  (`HostRow`'s `removing`).
- **Subscribe at the leaf.** `useWatch`, `useController` and `useFormState`
  take `control` and run in the component that shows the value; `select`
  narrows a query to what a row renders. A page-level `useWatch` re-rendered a
  whole register page, art panel included, on every keystroke. `PermissionPicker`
  held one flat `Scope[]` for eleven groups, so granting one re-rendered
  thirty-three toggles; each row takes its own field off the form now.
- **A component owns one job, and the job is named by what updates it.**
  The old `data-table.tsx` held the search field, the rows and the selection:
  three things on three different clocks, so each one's update redrew the other
  two.
  The split that matters is by clock, not by length — a keystroke, a page, a
  tick. When you cannot name the second job, there isn't one.
- **One component per file** in an app. Biome's `noNestedComponentDefinitions`
  catches one declared inside another; `pnpm check:structure` catches two
  declared side by side, which Biome does not see. The kit is exempt: a
  primitives file there exports a family meant to be read together.
- **No effects.** Nothing in the console calls `useEffect`, `useLayoutEffect`
  or `useInsertionEffect`: not a component, not a hook in a `hooks/` file, not
  a package's hook. `pnpm check:structure` refuses the call. Find the need on
  the left; most need no hook at all:

  | The need | What to write |
  | --- | --- |
  | a value made from props, state or a query | compute it in render, in a `lib/` function |
  | something a person did (saved, picked, closed) | that handler, or the mutation's `onSuccess` |
  | remember a choice on this device | the setter writes it, in the same call |
  | start again when the record changes | a `key` on the component; a form's `values` |
  | data, a poll, a debounce, a clock, a copy flash | the product package's query hook; `useDebouncedValue`, `useNow`, `useCopy` |
  | a value that lives outside React (a media query, a store) | `useSyncExternalStore` in a hook named after it |
  | an event on an element | that element's prop |
  | a redirect, a default for the address | the route's `beforeLoad`; `<Navigate replace>` |
  | a shortcut, any event of the window or the document | `useGlobalEvent` |
  | code that works on an element: an observer, a canvas, an editor | `ref={useElement(attach, deps)}` |
  | a socket, a stream, a register: open now, stop later | `useSubscription(key, open)` |
  | one timer | `useTimeout(key, ms, run)` |
  | what a listener or a timer calls, up to date | `useLatest(value)` |
  | stop what a handler started | `useOnUnmount(run)` |
  | a write owed because something appeared, not because someone acted: mark what opened as read, exchange an OAuth code | `useOncePer(key, run)` |

  The last seven rows are the shared hooks, and the only code that calls an
  effect: `useGlobalEvent` and `useElement` from
  `@oppenheimer/design-system-web`, the others from
  `@oppenheimer/frontend-core/react` (`src/react/effects.ts`). They take a key,
  not a dependency array: `null` is "not now", and what they call is always the
  latest function. `useOncePer` is the last resort. Setting state in it from
  props, a query or other state is the effect this rule removed, under another
  name: derive it. The practice `effect-sets-state` refuses a function handed
  to it or to `useSubscription` that only sets state, or that fetches. A new
  shared hook needs a need no row covers, and a decision in
  `product/decisions.md`; a second copy of one never does.

  The design system wraps the DOM and keeps its own effects. In the phone app
  an effect lives in a `hooks/` file with a one-line comment that names the
  system it synchronises with (a subscription, a timer, an imperative library);
  Biome forbids `useEffect` anywhere else there. It never derives state, resets
  on a prop change, chains updates or fetches: the same practice refuses what it
  sets or fetches as it runs.
- **The React Compiler is on** in the app. No manual `useMemo`,
  `useCallback` or `memo` outside `hooks/` (where a library may need a stable
  identity). Biome forbids the import, and `React.useMemo` or `React.useEffect`
  through the namespace too (`biome-plugins/react-through-its-namespace.grit`).

  It is an optimisation, not the structure. It memoises a badly-shaped
  component into a clean profile — measured, it took the permission picker
  that rule was written against from thirty-three wasted renders per click to
  zero, and that screen's threaded query from one to zero — so a profiler will
  not show you any of this. That is why the two rules at the top of this list are checked rather
  than profiled, and why a `*-render.spec.tsx` runs with the compiler **off**.

  The converse is the trap: splitting a component into files does not isolate
  anything by itself. The old `DataTableRow` was its own file and a tick still
  redrew the page, because the setter that a tick calls lived in the shell above
  it.
  A split isolates an update only when the state that update writes moves with
  it.

  The compiler also gives up silently. The build runs its oxc port with
  `panicThreshold: 'none'`, so a component it cannot compile (a ref written
  during render, a default parameter that is an arrow function, a `throw`
  inside `try`, react-hook-form's `watch()`) ships unmemoised and nothing
  says so. `pnpm check:compiler` lists every one.
- **A component whose cost is the point gets a render budget.** Name it
  `*-render.spec.tsx` and it runs in the `render-budget` vitest project, which
  does not enable the compiler. `new-session-composer-render.spec.tsx` asserts
  that a keystroke in the composer re-renders none of the chips beside it.
  Budget every clock the component has, not the one you just fixed: a search
  field was once added to a permission dialog with the query one component too high, and it
  was the missing burst assertion that let it through. Write the harness so the
  value feeds back the way the real caller feeds it, or the test passes on the
  shape it was meant to forbid.
- **Contexts split by change rate.** A provider that holds a value and its
  setters exposes them so a toggle does not re-render the tree.

  A form whose fields are spread over several components is the common case, and
  the answer is a store behind a context whose value never changes: New
  session's draft is a React Hook Form store (`use-new-session-form.ts`), the
  context carries the form object — one identity for its whole life, unlike
  `FormProvider`, which spreads the methods into a new object on every render —
  and each chip is a component that binds its own field with `useController` or
  `useWatch` and fetches the list it draws. The form that owns the store
  reads no field, so it renders once; `new-session-form-render.spec.tsx`
  asserts that a pick renders only the chip that was picked.
- **Generic React hooks live in the design system's `hooks/`.** `useControlled`
  (the `value` / `defaultValue` / `onChange` triple), `useDebouncedValue`,
  `useDebouncedCallback`, `useNow` and `useStickToBottom` (a chat that
  follows its latest line) are exported from `@oppenheimer/design-system-web`,
  the lowest React package the kit, the apps and the design system's own
  components all share. A hook there knows nothing of the product or of a
  query; one that does belongs in a product package or a module's `hooks/`.
  Before writing a controlled/uncontrolled pair, a debounce or a clock, check
  that directory; a timer or a latest-ref is a shared hook of the table above.

- **A clock is an input, never a read in render.** `Date.now()` or `new Date()`
  inside render is cached by the compiler on the inputs it can see, so an age
  stops moving. Take the time from `useNow(interval)` in the lowest component
  that draws it, and hand a one-second tick to a leaf of its own — the
  pairing countdown and the provisioning clock are elements in their parent's
  slot, so a tick re-renders a line of text and not the dialog around it.
- **Queries share entities across refetches.** The entities are classes,
  which TanStack Query's default structural sharing does not look into, so
  without `shareEntities` every refetch hands every reader a new object per
  row. A query hook in a frontend package's `src/react/` calls `useQuery`,
  `useQueries` or a `useSuspense…` twin from
  `@oppenheimer/frontend-core/react`, which apply it (a query that must not
  share passes `structuralSharing: false`); `pnpm check:structure` fences
  TanStack's own out of those files. A list hook takes a narrowing `select`,
  and a read that only happens in an event handler uses the module's
  `use…Snapshot()` rather than subscribing.

- **A decision about time is config; a unit is not.** How long data stays
  fresh, how often a clock on screen moves, how long input waits, how many
  times a request is retried: a value in `CORE_CONFIG`
  (`@oppenheimer/frontend-core/config`) when any product lives with it, or in
  `CONSUMER_CONFIG` (`@oppenheimer/frontend-consumer/config`) when it is the
  console's, because the kernel never names a product. Polls are `LIVE_POLL`,
  below. A unit (`MINUTE = 60_000`), a protocol fact (an escape code, the API's
  page maximum) and a small value with one reader that is part of how that
  code works (a "Copied" flash, a resize settle) stay a constant where they
  are used.

- **Polling is one policy.** `LIVE_POLL` in the product package
  (`src/react/live-poll.ts`) owns every poll: its interval and whether it
  keeps running while the tab is hidden. A package hook spreads
  `usePollWhile(kind, queryKey, active)` and says only when the thing it
  watches is still moving; a module never sets `refetchInterval` and asks
  for the hook that already polls (`useHostPresence`). A poll that watches something finish keeps running on
  a hidden tab, because that is the tab the reader leaves while it runs;
  presence, which never settles, does not. `pnpm check:structure` fails a
  `refetchInterval` anywhere but that file. The query key is how a poll
  meets the workspace event stream: while the stream is live, a poll whose
  key its coverage table (`workspace-events.ts`) says it carries stands
  down, and polls again the moment it drops. A new event goes in that
  table, never in the hook. Which reads have a poll: `client-state.md`.

## The page frame is the shell's

- **The pane owns the ground.** `AppShell`'s pane paints the export's grey
  (`canvas-recessed`) under everything, once; no frame or screen paints it.
  Settings has its own shell on the same grey.
- **A measure is a page the shell frames.** The route names it as
  `staticData.pane`, on the layout route of its subtree where it has one
  (`plan.tsx` and `automations.tsx` render nothing but their `Outlet`), and the
  shell draws the frame at it: the scroll, the measure, the gutter. There are
  four widths and one gutter (32px, 16px on a phone):
  `status` (420px) and `composer` (760px), centred in the pane; `prompt`,
  760px inside its gutter at the pane's foot (New session); `narrow`
  (760px, the default, and the session terminal and chat), `wide` (1040px, tables),
  `board` (1240px); and `fluid`, no measure. A page that opens at the top
  opens 24px under the page bar. A bot's chat and Settings take the 760px
  and the gutter too; a screen never invents a width or a padding of its
  own. A route whose views are search params may declare the pane as a function
  of its search. The screen renders content only; the frame opens a new page at
  the top without remounting it.
- **A bar that stays put is the shell's slot, not a frame.** The kit's
  `PageBar` puts what a screen hands it above the page; the page under it is
  still the route's measure.
- **Every console page can fold the sidebar away.** The shell draws the bar
  every page opens with, the sidebar toggle alone, so a new page needs
  nothing. A route whose screen has something for that bar declares
  `staticData.bar: 'own'` and its screen draws it: the kit's `PageBar` with
  its slots filled (a session, a bot's chat among Sessions' tabs), the toggle in
  a corner over the page (a bot's own chat, `SidebarToggle variant="floating"`), or a head of its own led by `SidebarToggle`
  (the Inbox's list, which is the page on a phone), in every state it draws,
  its failure included. An empty `PageBar` on a route the shell draws for is
  never the answer.
- **`full` is only a box that is the pane** and must not scroll outside
  itself: the session terminal, a bot's chat, the Inbox, an artifact in Plan. A
  state of it that is not a route (a session still being prepared) renders the
  kit's `PageFrame`, and so does a page outside the console's shell (a shared
  artifact).
- **The pane owns its edge.** A screen takes drops with `usePaneDrop`; the
  pane listens and draws the outline. A child that reaches the frame's edge
  opts in with `data-bleed`; the frame cancels its gutter for it.

`pnpm check:structure` fails an app file outside `src/public/` that
paints `bg-canvas*` or `bg-background`, renders `EditorPage` or
`EditorPageBody`, or has an element that scrolls around a centred `max-w-*`
column.

## Routing is its own skill

`apps/web` routes with TanStack Router, where a file's
name decides both its URL and the layout chain that renders it. Before adding,
moving or guarding a route — or touching `routeTree.gen.ts`, `beforeLoad`,
`validateSearch` or route `staticData` — read the `/tanstack-routing` skill
(`.agents/skills/tanstack-routing/`). It carries the file-name table, the
guard and search-param rules, and the check that proves a restructure did not
change a URL.

## Nothing is kept for later

`pnpm check:unused` runs knip (`knip.json`) over `apps/web` and the kernel,
product and kit packages, and fails on an unused file, dependency or export.

- An export is checked **through its package's barrel**, the kernel's
  included: a package exports what the console imports and nothing else. A
  hook, key factory or error catalog only the package itself uses stays in it,
  unexported. Keeping something "for a later screen" is the shape this check
  exists to stop — the later screen re-exports it.
- A kernel export that is a documented contract with no caller yet (the
  flags rule's `useFeatureFlag`, the analytics doc's `useCaptureEvent`) is
  tagged `/** @public <why> */` on its line in the barrel. One symbol, one
  reason; never a package or a file.
- Exported types are not checked: they cost nothing at run time and are the
  vocabulary a caller annotates with.
- Knip does not see class members; the practice `member-read-by-specs-alone`
  does. An entity's getter that only a spec reads has no caller. When you delete the
  last caller of a hook, delete the service and repository methods only it reached,
  and the error codes only they raised.

## Patterns agents get wrong

- Grouping by technical kind: a row in the module's `components/` that one
  table uses, a hook in the module's `hooks/` that one dialog calls. It goes in
  the unit that uses it.
- Creating `components/<screen>/`, `hooks/` or `utils/` in `src/` itself, or a
  folder of code beside `src/`. No rule on the layers reads such a folder, so
  the checker rejects it.
- Naming a module after the page (`settings`, `team`, `home`) instead of the
  domain module it renders.
- Adding a sub-folder inside `components/`. A piece with private files is a
  unit of its own.
- Threading a query's result down because a private file may not read. Make
  that file a unit, or declare it under `reads`.
- Writing a helper a second time instead of promoting the first. Search by what
  it does before writing one, not by the name you would give it: `git grep` the
  selector, the constant or the formula (`86_400_000`, `isContentEditable`,
  `[role="dialog"]`) across `apps/web`, `packages/frontend` and
  `packages/shared`. Arithmetic on calendar days is `@oppenheimer/shared/time`;
  the viewer's own today and a day in words are `calendar-day.ts` in the
  kernel, which `packages/shared` cannot import, so a rule on days that only
  the clients read goes in the product package. A second copy in another module
  moves to the kernel, the kit or the product package in the same change.
- Putting `useWatch` or a query in the page and threading the value down. The
  page is where an agent lands first, and `/scaffold-feature` hands it a
  screen *and* the panel it composes for exactly that reason.
- Forwarding a prop a component never reads, so the thing below it can have a
  value the thing above it fetched.
- Letting a controlled input's value reach a component that maps over rows.
- Splitting a file to satisfy a number, and reporting the split as a fix.
- Passing a whole collection to a cell that needs one entry of it: a `Map`
  rebuilt each render invalidates the column factory that closes over it, and
  every cell with it.
- Reaching for `useOncePer` to reset a form when a prop changes: React Hook
  Form's `values` option does it, with `resetOptions: KEEP_TYPED` (`forms.md`).
- Renaming a route file without checking the URL it produces. In file-based
  routing a rename is a URL change; `/tanstack-routing` has the diff that
  catches it.
- Putting two opposite guards on one shared layout route instead of giving
  each subtree a pathless child that carries its own.
