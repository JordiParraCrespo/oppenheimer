---
name: scaffold-feature
description: Build a feature in the Oppenheimer web console (apps/web) the way a senior frontend engineer on this codebase would. It starts from the domain module in packages/frontend (sessions, hosts, projects, installations, automations, organizations, profile, or the kernel's), writes down every query and mutation and which component draws each result, then places each piece in the unit that uses it, and it ends with the checks passing. Use it whenever the user asks for a new screen, page, section, dialog, form, list, settings page or UI flow in the console. Also use it when they describe something that needs UI ("show a host's activity", "let people pause an automation from its row"), when a new API endpoint needs a screen, or when they ask to review, fix or refactor a frontend feature, even if they never say "feature" or "scaffold".
---

# Build a console feature

This skill turns a request into a feature that passes review here and still
holds up when the next person changes it. The standard is three rule files,
and you should read them first:

- `.agents/rules/frontend-architecture.md`: placement, what may import what,
  the render rules.
- `.agents/rules/forms.md`: React Hook Form over a shared Zod schema.
- `.agents/rules/frontend-ui.md`: design system first, the colour vocabulary,
  dates, translations, e2e.

What the screen shows and says, its states and its copy, is the
`interface-design` skill: run its steps 1 and 3 inside this one.

This skill is the process that gets you there. The rules are applied because
of the reads and writes the feature makes, not recited from memory.

There is one frontend app, `apps/web` (the console). `apps/web-showcase` is
the design system's gallery, not a product surface: nothing here goes there.

The reference features:

- `apps/web/src/hosts`: Settings → Hosts. In
  `screens/hosts-settings/`, a screen that composes, a list that draws the
  read's states (`host-list.tsx`) over the rows that fetch
  (`host-list-rows.tsx`), a row that owns what its menu opens
  (`host-row.tsx`) and a rename form that never fetches; in `dialogs/`, a
  remove dialog that owns its mutation.
- `packages/frontend/consumer/src/modules/hosts` with
  `react/hosts.queries.ts`: the domain module, its key ladder, a narrowing
  `select`, one poll for every reader and the `useHostsSnapshot()` read.
- `apps/web/src/sessions/__tests__/sessions-sidebar-render.spec.tsx`:
  a render budget, one assertion per clock.

Read the one closest to your task before writing.

## 1. Decide the size of the change

Most requests are one or two files in a module that already exists, not a
new module. Before creating anything, answer these:

- **Which module does the UI render?** `apps/web/src/<module>/` is named after
  a module of the kernel, `packages/frontend/core` (`auth`, `users`,
  `release` and others), or of the product package,
  `packages/frontend/consumer` (`sessions`, `hosts`, `projects`, `tasks`,
  `bots`, `inbox` and others), or is on the app's allowlist (`public`: pages
  that render no entity). Never name it after a page (`settings`, `console`,
  `home`). `ls packages/frontend/*/src/modules` shows what exists.
  - `sessions` are the agent sessions (a worktree and a tmux terminal on a
    host). The browsers signed in to an account are `profile`
    (`useSuspenseProfileSessions`), not `sessions`.
  - `installations` are the workspace's GitHub App installations and their
    repositories; `projects` group repositories and default a host and agent.
- **Does `apps/web/src/<module>/` exist already?** Then add a unit to it, or a
  file to the unit that uses it, and do not run the generator.
- **Is it a screen this console has?** Settings is its own chrome beside the
  console (`routes/_authenticated/settings.tsx`); each settings page is a
  child route and a `SettingsSidebar` item, not a `?section=` pane. Creating or
  editing a project or an automation, and pairing a host from the console, are
  dialogs over the page the reader is on, opened with `useConsoleDialog()`
  (`lib/console.ts`), not routes. The rail switches the console between its
  lists (sessions, bots, automations, tasks and others), and the sidebar shows
  the list the page belongs to (`useConsoleList()`). Workspaces are personal:
  there is no roster, invitation or team UI to build, whatever the API serves.
- **Does the API serve it?** Look for the endpoint in `apps/api/openapi.json`
  and the generated client in `packages/frontend/api-client`. If it isn't
  there, the backend comes first (`/scaffold-module`, then
  `pnpm generate:api-client`), or the feature waits. Never fake data: see
  "Never ship a placeholder number" in `frontend-ui.md`. A screen drawn ahead
  of its API keeps its primary action off rather than pretend, as the
  `automations` pages did before the API named the entity.
- **What does the API allow and refuse?** Read the controller behind each
  endpoint, not only its path:
  - its `@CheckPolicies`, which is the permission each action needs;
  - the errors it throws (and their rows in the error catalog);
  - the business rules enforced below it, in the domain entity or the
    command handler (a removed host leaves the list; an archived project's
    directory name is never reissued; a token may only be revoked by the
    user who owns it).

  The UI mirrors all of these (step 3). An action the server would refuse is
  not offered, or it says why.
- **Build what was asked.** A filter, a key variant or a column that no screen
  uses is dead code on the day it lands. Note it as a follow-up instead.

When something here changes the design and cannot be inferred, ask. Otherwise
state your assumption in the summary and move on. Build the screen from the
design system's components and tokens, never around them.

## 2. The domain leads: the module in the product package

When the module does not exist, or lacks the call you need, add it before any
UI. Put it in `packages/frontend/consumer`, or in core when the kernel owns
it. The steps are the "Add a module to a product package" cookbook in
`packages/frontend/ARCHITECTURE.md`, with the code in
`references/templates.md` §1–3. In short:

1. **Entity:** a class with readonly fields and derived getters. It is what
   the UI needs, not the DTO; a fact the API did not report is `null`, never a
   placeholder (`HostDetails`).
2. **Errors:** `THINGS_CLIENT_00n` fallbacks, used only when the API sent no
   problem document.
3. **Repository:** each method is one `callApi(ThingsErrors.X, async (api)
   => …)` from `@oppenheimer/frontend-core/kernel` (a module never imports the
   package's root, which brings React), which calls `heyApiSdk` from
   `@oppenheimer/api-client` through `api.body` / `api.result` (the SDK
   function is the API slice's name: `FindThingsHttpController` is
   `findThings`) and maps DTOs to entities. `api.body` fails an absent
   body: a failed read, never `[]`.
4. **Module, tokens, `ConsumerApp` getter** — and a **service only when a
   method does more than call the repository**; otherwise the getter returns
   the repository (`packages/frontend/ARCHITECTURE.md`, step 4).
5. **Query hooks** in `src/react/<module>.queries.ts`:
   - A **key factory with one function per level**
     (`all → lists() → list(filters) → details() → detail(id)`, nested
     resources under their detail as in `installations.keys.ts`), in
     `src/react/<module>.keys.ts` beside the hooks.
   - `skipToken` for a missing input, never `enabled` beside a `queryFn`.
   - `useQuery`, `useQueries` and their `useSuspense…` twins come from
     `@oppenheimer/frontend-core/react`, which share entities across refetches;
     `pnpm check:structure` refuses TanStack's own here. A list hook takes a
     narrowing `select`; a read that only happens in an event handler gets a
     `use…Snapshot()` instead of a subscription.
   - A mutation hook is `mutation({ run, invalidates, update })`
     (`src/react/mutation.ts`), which does its cache work before the caller's
     `onSuccess`. Invalidate by the narrowest prefix that covers what changed,
     and write the row the server returned with `setQueryData` when you have
     it. Never a bare `invalidateQueries()`. A write with an `onMutate` or
     `onError` of its own is a `useMutation` with
     `...withCacheOnSuccess(options, update)`.
   - The Biome plugins in `biome-plugins/*.grit` enforce the key-factory,
     `skipToken` and `withCacheOnSuccess` rules; the guide is
     `apps/docs/docs/architecture/query-keys.md`. The key factory stays in its
     file; the barrel exports the hooks the app imports (`pnpm check:unused`).
   - A poll is a kind of `LIVE_POLL` (`src/react/live-poll.ts`): the hook
     spreads `usePollWhile(kind, queryKey, stillMoving)` after its options, and
     the console calls the hook that already polls (`useHostPresence`) rather
     than setting `refetchInterval`.
6. Leave the persisted cache alone: nothing is stored unless its key prefix is in
   `CONSUMER_PERSISTED_FEATURES` (`src/react/persistence.ts`) or the read opts in
   with `meta: PERSIST_META`. Add one only for plain data that names nobody's
   work and is needed before the API answers, never for entities or secrets.
7. Unit-test the entity getters and the key factory (`__tests__/`,
   `react/__tests__/query-keys.spec.ts`).

A flow that chains several calls (ask a host for its home folder, then start a
session in it) is one hook in the product package, not a `useMutation` written
in a screen. Screens call hooks; they don't orchestrate the API. A live stream
(the session's terminal, `sessions.stream.ts`) is the product package's too.

## 3. Write the render plan

This step is where most features go wrong, and the one most agents skip. List
every read and write the feature makes, and for each one the **lowest
component that draws the result**. That component is the one that calls the
hook.

| # | Hook | Drawn by | Updates on | Allowed when | Notes |
| --- | --- | --- | --- | --- | --- |
| R1 | `useThings()` | `thing-list/thing-list.tsx` | refetch, a create, a remove | `read Thing` | the create card must not re-render on it |
| R2 | `useThingCatalog()` | `create-thing/create-thing.tsx` | once | — | the list does not need it |
| W1 | `useCreateThing()` | `create-thing/create-thing.tsx` | submit | `create Thing` | the form beside it takes `onSubmit`, `pending` and `error` |
| W2 | `useRemoveThing()` | `dialogs/remove-thing.tsx` | confirm | `delete Thing`, row still active | the row owns *whether* it is open, since its menu unmounts |
| C1 | `useNow(60_000)` | `thing-list/thing-seen.tsx` | a minute | — | a clock is a leaf of its own |

The list, the create card and the ages are inside `screens/things-settings/`:
each component that reads is the entry of a unit of its own there.

"Allowed when" is the endpoint's `@CheckPolicies` rule plus any business rule
from step 1.

- **Actions:** each action is offered only where the server would allow it,
  and never where a business rule makes it a certain refusal. A workspace's
  owner holds every rule today, so the console's rows are ungated; a screen
  whose endpoint does need a rule reads the caller's ability from the kit's
  `useAbilityState()` (`shell/hooks/use-ability.ts`, what the nav filters
  with; export it from the shell barrel when the first screen needs it) and
  hides the action rather than letting it end in a 403.
- **Nav rows:** a gated row in `apps/web/src/lib/nav.ts` takes `policies` from
  `ENDPOINT_POLICIES['<METHOD> <route>']` (`@oppenheimer/shared/permissions`),
  never a literal rule list. A `SettingsSidebar` item carries none.
- **States:** every read renders four states:
  - loading: a placeholder in the shape of what replaces it, in
    `QueryState.Pending` (a `<view>-skeleton.tsx` beside the view, drawn in the
    data's own container, static labels written, a bar per line at the
    line's height, never a `0` for a count not given; frontend-ui.md "A
    placeholder has the shape of what replaces it"), or nothing until the
    first answer when the frame draws nothing there. `pnpm check:structure`
    fails a slot that is only a slab;
  - empty: `EmptyState`, in the tier its doc comment names for where it
    stands (illustrated, icon or inline);
  - **failed:** `QueryState.Error` with a `fallback`, an alert with Try again
    *instead of* the list. Never the empty state: "no hosts yet" after a failed
    request tells the reader something false. A refetch that fails over a list
    already drawn keeps it, with the kit's `ErrorAlert` above;
  - loaded.

Then check the plan against the render rules:

- **Only one reader?** That reader calls the hook, and the screen above it
  doesn't. A screen that subscribes only to hand the result to one child
  fails `pnpm check:structure`.
- **Two siblings share one result?** Fetching once above them is fine. Say
  so in a comment (`SessionPane` reads the one session its branches draw).
- **Forwarded props:** a component that may read but hands a data
  prop straight on without reading it is the mistake the rule names; the
  structure check does not catch it yet, so the review in step 6 must.
- **Clocks:** a keystroke, a poll, a tick and a refetch each update something
  different. A component that holds two of them is two components. Time is
  `useNow(interval)` in the lowest component that draws it, never
  `Date.now()` in render.
- **Live input values** never reach a component that maps over rows. The
  field keeps the half-typed value and hands up the settled one
  (`useSearchDraft` in the kit).
- **State lives in the lowest component that reads it.** The exception: a
  dialog opened from a row's menu keeps its open state in the row or the
  list (`HostRow` holds `removing`), because the menu's content unmounts.
- **Subscribe at the leaf:** `useWatch`, `useController` and `useFormState`
  go in the component that shows the value, never at form or page level; a
  row subscribes to one entity by `select`. A form spread over several
  components is a store behind a context whose value never changes
  (`use-new-session-form.ts`).

## 4. Place each piece

In `apps/web/src/<module>/` a file sits with the view that owns it; "A module in
the unit layout" in `apps/web/ARCHITECTURE.md` has the tree, "Where a new file
goes" settles a doubt, and "One screen, file by file" explains the hosts page.

| Piece | Goes in | May fetch or use the router |
| --- | --- | --- |
| Page body a route mounts | `screens/` | yes |
| A part of a screen that reads or owns a mutation: a list, a card | a unit inside the screen's folder, `screens/<screen>/<part>/<part>.tsx` | yes |
| A table | `tables/<table>/<table>.tsx`, always a folder, its rows and facets beside it | the entry |
| A dialog, owning its mutation, even with one opener | `dialogs/` | yes |
| A pane or control a route or several units mount | `<unit>/<unit>.tsx` at the module's root, always a folder | the entry |
| A form: props in, `onSubmit` out | the dialog or screen that uses it; `forms/` when several do | **no** |
| Entity UI: a row, a cell, a pill, a menu, a `<view>-skeleton` | beside the entry that draws it; `components/` when several units do | **no** |
| `use-*.ts`: one interaction's state and actions | the unit's `hooks/`, or the module's when several units use it | yes |
| Types, mappers, constants; no JSX | the unit's `lib/`, or the module's when several units use it; a route's search schema in the module's | — |

- **What a unit keeps private:** outside its folder, only its entry and its
  skeleton are imported; inside it, only the entry and the hooks read. When a
  private component must read (a suspended list under its `QueryState`, a row
  that owns its rename), make it a unit inside this one or list it under
  `reads` in `apps/web/units.cjs`; a file code outside needs goes under
  `exposes`. A screen or dialog that is a single file needs neither.
- **The route file composes:** its `Route`, `validateSearch`, `beforeLoad`,
  `staticData` and a component that renders one screen. Under 120 lines, with
  no query in it that a unit could own. Anything that creates,
  moves, renames or guards a route file, or touches `routeTree.gen.ts`, is
  the `/tanstack-routing` skill: a route file's name is its URL.
- **Guards:** `_authenticated` already guards the console and sends an
  account with no workspace to `/onboarding`; a new screen under it inherits
  both. Other guards follow `/tanstack-routing`.
- **Sharing:** modules never import each other. What a second module needs
  moves to the platform kit (`packages/frontend/web`, under a concern) when
  the second consumer appears. Platform-free logic (formatting, slugs,
  permissions) goes to core or the product package, never the kit. Generic
  React hooks (`useNow`, `useDebouncedValue`, `useControlled`) are the
  design system's.
- **Layout:** no loose file at the module's root, no folder inside a
  `components/`, `hooks/` or `lib/`, no `index.ts`, one component per file,
  kebab-case names. Import inside the module by relative path, and a module
  from a route as `@/<module>/screens/<screen>/<screen>`.

For the shapes that recur (a list with a row menu, a create card, an inline
or dialog edit, a settings page, a detail screen, a gated screen, a stepped
editor page), read the matching entry in `references/patterns.md`.

## 5. Write the code

Run the generator only for a **new** module:

```bash
node scripts/scaffold-feature.mjs --app web --module <module> [--screen <name>]
```

It creates a screen and the panel it composes, a unit inside the screen's
folder, so the query starts one level down. Every other folder comes with its
first file. Then write the pieces from your plan, following `references/templates.md`:

- **Design system and kit first.** Read
  `packages/frontend/design-system/web/src/index.ts` in full (its exports are
  multi-line) and `packages/frontend/web/src/index.ts` before writing markup.
  - Kit: `ConfirmDialog`, `QueryState`, `ErrorAlert`, `notifySuccess`,
    `RouteError` / `RouteNotFound`, `useZodResolver`, `SidebarSearchField`,
    `useLocale` and the date formatters, `SettingsSidebar`; `useErrorMessage`
    comes from the kernel's React entry.
  - Design system: `SettingsTitle` / `SettingsGroup` / `SettingsRow` for a
    settings page, `HostCard`, `EmptyState`, `Skeleton`, `Callout`,
    `Badge` (lifecycle `active` / `paused` / `ended` / `draft`, `neutral` for
    metadata), `Button` with `pending` and `pendingLabel`, `Field*`,
    `DialogBody`, the `PageHeader` parts, `ChipSelect`, `DropdownMenu*`. The
    table in `frontend-ui.md` says which one answers which need.
  - There is no data table in the kit yet. A list that pages or filters keeps
    search, filters and page in the URL, as its routes' search schema, and
    sends them to the API (`frontend-ui.md`, "A list's query lives in the
    URL"; the runs list is the example); build it in the module and promote
    it on the second.
- **Colour:** the semantic tokens: `text-fg`, `text-fg-muted`,
  `text-fg-subtle`, `text-link`, `bg-canvas`, `bg-surface-*`, `bg-control-*`,
  `border-border`, `border-border-subtle`, `--accent-*`, `--status-*`. The
  older `text-ink-*` aliases are for screens not yet ported, not new code. No
  shadcn aliases (`text-muted-foreground`, `bg-background`), no stock
  Tailwind colours, no `dark:` overrides, and no class the theme doesn't
  declare: check `globals.css`.
- **Forms:** `useForm` with `useZodResolver(schema)` from
  `@oppenheimer/frontend-web`, the schema from
  `@oppenheimer/shared/schemas/<area>` (the schema's own subpath rather than
  the package root; a new `<area>.schema.ts` is a subpath with no config),
  `noValidate`, `Field` with `FieldLabel`,
  `FieldDescription` and `FieldError`, `data-invalid` and `aria-invalid`
  both set. A picker is a `Controller`. An edit form takes `values` with
  `resetOptions: KEEP_TYPED`: it follows the record, and a refetch leaves what
  was typed. A form that has created something, or is given another record,
  starts afresh with a new `key`. Neither takes an effect. The form never
  applies its own side effects (theme, language, navigation); whatever owns
  the mutation does that on success.
- **Feedback:**
  - Success is the kit's `notifySuccess('<key>', values)`, its copy under
    `toasts.*`, or the row visibly changing; never an inline "saved" row, and
    never both.
  - A failure the reader must act on stays on screen: the kit's `ErrorAlert` in
    the form or dialog, with the `error` and a `fallback`, or with the `message`
    that `useErrorMessage()` resolved. Never a toast, never a raw
    `error.message`.
- **Asking first:** anything destructive or irreversible (remove a host,
  stop a session, revoke a token, sign out a browser) goes through
  `ConfirmDialog` or a dialog shaped like `RemoveHostDialog`.
- **Text:** every string the reader sees goes through `t()`, including
  `aria-label`s, loading text and fallbacks.
  - Keys live in `packages/translations/{en,es}/<area>.json`, the same keys in
    both.
  - Then run `pnpm --filter @oppenheimer/translations assemble`.
  - Delete the keys you stop using, from every locale.
- **Labels drawn from data** (a status, a role) are translated for display,
  but anything keyed on the value, such as a colour or an icon, still reads
  the raw value (`HostCard` takes the stored `status` for its dot and the
  translated `state` for its words).
- **Dates and numbers:** `useLocale()` plus the kit's `dateFormatter`,
  `formatMediumDate`, `formatDateTime`, `formatRelativeTime`. Never
  `toLocaleDateString()` without a locale, never an `Intl` formatter built in
  render, and never read `i18n.language` directly.
- **Effects and memo:**
  - No effect anywhere, a `hooks/` file included. The table under "No effects"
    in `.agents/rules/frontend-architecture.md` says what to write instead, and
    which shared hook covers the few needs React cannot.
  - No `useMemo`, `useCallback` or `memo` outside `hooks/`; the React
    Compiler is on. `pnpm check:compiler` lists what it silently left
    uncompiled; a new entry on a fast clock is yours to fix.
- **Data:**
  - Never ship a placeholder number or fake row. If the value isn't
    available, render nothing.
  - A new third-party origin goes in `CSP_CONNECT_ORIGINS`, and in `CSP_SCRIPT_ORIGINS` only if it serves script the console runs.
  - An HTTP call goes through the product package, never a `fetch` in a
    screen.

## 6. Review against the rules

Go through the "Patterns agents get wrong" lists at the end of
`frontend-architecture.md` and of `apps/web/AGENTS.md` item by item. For
anything beyond a small change, run `/frontend-audit diff --base <ref>` over
the branch: it reviews the clocks and re-renders the scripts cannot see,
against the same rule catalog. Then read the feature as the person who will
change it next:

- Which update redraws the most? Type into a field, settle a poll, let a
  minute pass. Does anything outside the component that changed re-render?
- Does any component take a value it only hands on?
- Is there any string, date or number that is not translated or formatted
  with the locale?
- Is there a helper that already exists in the kit, core, the design system
  or another module? Promote it or import it; never write it a second time.
- Does every destructive action ask first, and does every failure say
  something the reader can act on?
- Does every success have exactly one confirmation?

Fix what this finds before presenting.

## 7. Prove it

Run the checks:

```bash
node .agents/skills/scaffold-feature/scripts/verify-feature.mjs [--module <module>] [--base <ref>]
```

It runs the checks a contributor runs, in order, and stops at the first
failure:

- `pnpm check:structure` (placement, names, the query-stays-home scan, no
  effect, and the tests that pin them)
- dependency-cruiser for `apps/web` and every frontend package you changed
- Biome over the app, the changed packages and the e2e suite (the
  query-key, `skipToken` and `withCacheOnSuccess` plugins included)
- the practices (`pnpm check:practices`), on the files the branch changed
- the typecheck, after building the workspace packages the app reads
- the unit tests of the module (or the app) and of the changed packages
- the design-system lint and the React Compiler bailouts, as reports

A step whose tools are not installed is reported as skipped, never as passed.

Beyond that:

- **A component whose cost is the point** (a list on a poll, anything typed
  into, anything on a tick) gets a `*-render.spec.tsx` asserting what one
  update renders, one assertion per clock. It runs in the `render-budget`
  project with the compiler off; see `sessions-sidebar-render.spec.tsx`.
- **Every place the feature shows** has a rendered spec on the real unit
  (`.agents/rules/testing-frontend.md`). Delete the line that mounts each one
  and see its spec fail.
- **A screen wired to the API** needs an e2e spec in the web suite
  (`references/templates.md` §9). If an existing spec drives UI you changed
  (labels, headings, URLs), update it in the same change. It needs the stack
  (`/local-stack`); if you cannot run it, say so.

If a check cannot run here, say so and name it. Never claim a check passed
when it didn't run.

## 8. Present the feature

When the task was a **review or a fix**, lead with the findings. List each
one with the rule it broke, where it was, and what you changed; say which
you left alone and why.

End with a short summary:

- The files, grouped by unit, and the module they render.
- The render plan table, with where each hook ended up and what gates each
  action.
- The checks and their results, and every check that did not run with the
  reason, the e2e spec included.
- Decisions worth a second look (what a confirm guards, what is not
  persisted, what was assumed in step 1).
- Follow-ups outside this change: an endpoint still missing, a
  `generate:api-client`, a helper worth promoting once a second consumer
  appears.
