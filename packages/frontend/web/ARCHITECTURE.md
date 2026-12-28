# @oppenheimer/frontend-web — concerns, layered

The web kit is what `apps/web` builds on below its routes.
Its top level is **concerns**, not kinds: `src/<concern>/<kind>/`, where a
kind is `components/`, `dialogs/`, `hooks/` or `lib/`. A concern is a subject
of the app's UI — the shell, the auth chrome, the forms — and everything that
subject needs sits in one directory.

The package is source-exported: `main` and `exports` point at
`src/index.ts`, so each app's Vite build compiles it and tree-shakes it.
`package.json` `sideEffects` lists the two files that do something when they
are imported: `src/i18n/lib/i18n.ts` configures i18next, and
`src/markdown/lib/math.ts` loads KaTeX's stylesheet. Everything else is pure
and may be dropped.

## The concerns

| Concern | What it holds | Layer |
| --- | --- | --- |
| `platform` | `LocalStorageService`, `sanitizeRedirect` — the browser, wrapped | leaf |
| `theme` | `ThemeProvider`, `useTheme`, `ThemeToggle` | leaf |
| `i18n` | the i18next instance and `i18nReady`, `useLocale`, `useApplyUserSettings`, `LanguageSwitcher`, `RelativeTime`, the date and duration formatters, `useStartFailure` (why a session did not start, for its page and the Inbox) | leaf |
| `analytics` | `createWebAnalyticsClient` (PostHog), `PageViewTracker` | leaf |
| `error-reporting` | `createWebErrorReportingClient` (Sentry, loaded on demand) | leaf |
| `forms` | `ErrorAlert`, `useZodResolver`, `SidebarSearchField` (a sidebar search box that keeps the half-typed word and hands its caller the settled one), `useServerFieldErrors`, `notifySuccess` (what a write says when it lands) | leaf |
| `markdown` | `Markdown`: markdown someone else wrote (a pull request's description, a bot's reply) as elements, never raw HTML; fenced code coloured with a copy button, links to a new tab. The caller sets it in `Prose` or `ChatReply`; `MarkdownLine` is the start of such a text on one line (a bot's sidebar preview), its marks read and its blocks flattened | leaf |
| `dictation` | `useDictation` (one field's recording, transcription and last problem), `dictationSlots` (it, as the design system's `DictationSlot` every host takes), `DictationField` (the two around a plain `Textarea`), `dictateInto` / `dictateIntoField` (what is heard, onto the end of a state draft or a form field). It takes a `VoiceInput` (`useVoiceDictation` in the product package) and knows nothing of the API | leaf |
| `launch` | The pickers a session is launched with, shared by New session and a task's Start session: `AgentSelect` (agent, model and effort on one button), `PermissionSelect`, `BranchSelect`, `effortChoiceFor` (the slider's levels and whether a pick is sent), `toBranchOptions`, `useModelFavourites` (the starred models, on this device). Takes its data as props | leaf |
| `chat` | What an agent's chat composer carries for both kinds of chat, a session's and a bot's: `ChatUsage` (the context meter beside the model, opening to the context in tokens, with Compact when the agent can be asked to, and a subscription's 5-hour and weekly windows with their resets), `ChatQueuedRow` (a message waiting for its turn on the composer's stack: send now, edit, remove). Props in, nothing fetched | leaf |
| `desktop` | `DesktopView`: a host's own desktop, live, with a bar that names it, Take control and Full screen. It opens watching. `connect`, the product package's factory for one dial, hands it a `DesktopChannel`, so it never names a host | leaf |
| `visual` | What an agent shows: `Visual` (a chart, figures, a table, a list or sandboxed HTML in a chat; a spec that is wrong becomes a quiet note), `VisualCard` (the same for a spec already checked) and `VisualPage` (a whole page of an agent's HTML, an artifact) | leaf |
| `stats` | What the statistics pages share: `StatChange` (a figure's change against the period before), `ListPager` with `listPageOf` (a long list's page and the way to the next), the bars, lines, ticks and labels of a chart (`dayOrWeekBars`, `weeklyPoints`, `modelSeriesOf`, `niceTicks`, `peakOf`, `calendarAxis`) and `formatUsd`, `formatPoints` | leaf |
| `pairing` | `PairingChrome`, the agent-first column that pairs a machine with a pairing it is handed (onboarding and the Add a host dialog): the agent prompt's card, the token line with the manual install behind it, and the Connection list. Settings composes `PairingToken` (the token and its countdown), `PairingInstruction` (the command and the agent prompt as one tabbed panel) and `PairingStatus` (waiting, then the machine that registered); a refused mint shows through `ErrorAlert` | middle |
| `layout` | `RouteError`/`RouteNotFound`, `AppPending`, `ConfirmDialog`, `QueryState` | middle |
| `shell` | `AppShell` (the sidebar, top bar, user menu and command palette are its parts), `SettingsSidebar`, `createDialogSlot` (one dialog up at a time, its actions and its request on two contexts; the app names the requests), the nav types | top |
| `auth` | `AuthLayout`, the auth primitives, `SocialLoginButtons`, `OAuthCallbackNotice`, `SessionRestoreError`, `redirectSignedIn` | top |

The lists live in [`.dependency-cruiser.cjs`](.dependency-cruiser.cjs), which
passes them to `packages/tsconfig/depcruise/frontend-kit.cjs`.

## The layering, and why

A leaf may import the packages below the kit, such as
`@oppenheimer/design-system-web` and `@oppenheimer/frontend-core`, and another
leaf, as `chat` does with `markdown`.
A middle concern may import a leaf. A top concern may import anything below.
Nothing imports upwards.

The rule exists because `shell` is where everything is tempting to put. Left
unlayered, a date formatter would import `useShell` for the workspace's
locale, a page header would import the sidebar for its width, and the shell would
become the dependency of every file in the package — one import cycle away
from being unbuildable, and impossible to render in a test without mounting
the whole app. Keeping `shell` and `auth` at the top means they compose the
kit and nothing composes them.

`AuthLayout` (top) importing its own primitives and the `NavTo` type from
`shell` is the direction the rule allows; `theme` importing `auth`
is not.

## Concerns meet at their index

`src/<concern>/index.ts` is the concern's public surface: it names each
export rather than re-exporting a directory, so what leaves the concern is
visible in one file. A concern imports another through that file only —
`import { useApplyUserSettings } from '../../i18n'`, never
`'../../i18n/hooks/use-apply-user-settings'`. `concerns-meet-at-their-index`
fails on the second form, and an app always imports `@oppenheimer/frontend-web`
itself, never a path into `src/`.

## How an app configures the shell

`AppShell` takes a `ShellConfig` (`src/shell/hooks/use-shell.ts`) and puts it
in context, so the sidebar, top bar and command palette read it instead of
being passed it. The app's `_authenticated` route decides who gets in and
what the shell shows — `apps/web/src/routes/_authenticated.tsx`:

```tsx
<AppShell
  nav={NAV}
  userMenuLinks={USER_MENU}
  rail={<ConsoleRail />}
  menu={<ConsoleMenu />}
  menuAction={<NewSessionPill />}
  sidebar={<ConsoleSidebar list={list} />}
  brand={<ConsoleBrand list={list} />}
  chrome={false}
>
  <Outlet />
</AppShell>
```

`nav` is the app's own `readonly NavItem[]` from its `lib/nav.ts`: each row
carries a route, an icon, a `nav.*` label key and the CASL `policies` its
destination needs, and `useAuthorizedNav` hides the rows the signed-in
ability does not satisfy. A gated row takes those `policies` from
`ENDPOINT_POLICIES` in `@oppenheimer/shared/permissions`, keyed by the method and
route its screen reads (`ENDPOINT_POLICIES['GET /tokens']`), rather than writing the
rules out — the API's own `endpoint-policies.spec.ts` pins its controllers to that
same entry. The kit
holds no route list: the URLs belong to the app.

The others are optional, and the console is the app that uses them. `sidebar`
replaces the nav list between the brand row and the account menu: the console
draws the list of the address there, such as `sessions/sessions-sidebar`, which
reads product hooks and so cannot live in the kit. `rail` is a strip to the left
of the sidebar that switches between those lists. `menu` and `menuAction` are the
head and the foot of the drawer on a phone. `brand` replaces the workspace row at
the top, `userMenuLinks` are account-menu rows above appearance and language, and
`workspace` is what the sidebar header names when no `brand` is given. `chrome`
is the one that takes things away: `false` drops the 56px bar, the ⌘K palette and
the hairline above the account row, which is the console — its sidebar is its
content, and the version-1 artboards draw none of the three.

A screen says how it wants to be framed with route `staticData.pane`, and
`AppShell` frames it: the pane paints the ground, holds a bar slot
(`PaneBar`), takes drops (`usePaneDrop`) and draws `PageFrame` at the
measure. `resolveContentPane` reads the innermost match that declares a
pane, the same way `AuthLayout` reads its legal note. Every console page
opens on a bar the shell draws, the sidebar toggle (`SidebarToggle`) alone.
A route that declares `staticData.bar: 'own'` gets none from the shell and
its screen fills the slot with `PageBar`: the toggle, then `leading`, `title`,
`meta`, `status`, `tabs` and `actions`, as a session and a bot's chat do. The
model is `.agents/rules/frontend-architecture.md`, "The page frame is the
shell's".

## How an app configures the auth layout

`AuthLayout` (`src/auth/components/auth-layout.tsx`) is the auth split: the
column on the left, the app's own `panel` on the right, the panel dropped
below 900px. It takes `product` (the wordmark's suffix, defaulting to the
product name) and `panel` (`apps/web` passes its photograph carousel; an app
with no atmosphere to sell passes nothing and gets the column alone). An app's
`_auth` route mounts it around its `Outlet` — `apps/web/src/routes/_auth.tsx`.

Everything else the layout needs is route `staticData`, read off the innermost
match that declares it, so a page overrides its layout and never reaches up
into the layout's state. There are two keys, `authWidth` and `legalNoteKey`,
and the second has three answers — absent for the default terms-and-privacy
line, a key for a page's own line, `null` for no line:

```tsx
staticData: { authWidth: 'wide', legalNoteKey: null }       // the onboarding steps
staticData: { legalNoteKey: 'auth.forgotPassword.legal' }   // one page's own line
```

The guard is not the layout's. `apps/web` puts its sign-in screens and its
onboarding flow under the same `_auth`, and they want opposite guards —
`_auth/_public.tsx` calls `redirectSignedIn` so a signed-in visitor is sent
to the console, `_auth/onboarding.tsx` sends a signed-out one to the login
page. An app with only the sign-in half would call `redirectSignedIn` from its
`_auth` route itself.

## Add a concern

1. `mkdir src/<concern>` and, inside it, only the kind directories it needs:
   `components/`, `dialogs/`, `hooks/`, `lib/`. No sub-directories.
2. Write `src/<concern>/index.ts` naming each public export.
3. Add `export * from './<concern>'` to `src/index.ts`.
4. Put the concern in `leaves`, `middle` or `top` in
   [`.dependency-cruiser.cjs`](.dependency-cruiser.cjs). It can be a leaf when
   it imports no concern, or only leaves.
5. Add its row to the table above, what it holds and its layer, and its line to
   `README.md`, "What it exports".
6. If a file runs code when imported, add it to `sideEffects` in
   `package.json`, as `src/i18n/lib/i18n.ts` is.
7. `pnpm --filter @oppenheimer/frontend-web arch lint typecheck test`.

## What `pnpm arch` enforces

- `no-circular` — no import cycles, counting value imports only.
- `leaves-stay-leaves` — `platform`, `theme`, `i18n`, `analytics`, `error-reporting`, `forms`,
  `markdown`, `dictation`, `chat`, `desktop`, `visual`, `launch`, `stats` never import a
  middle or top concern.
- `middle-below-top` — `layout`, `pairing` never import `shell` or
  `auth`, nor each other.
- `concern-has-a-layer` — a concern is a leaf, in the middle or on top.
- `concerns-meet-at-their-index` — a concern reaches another only through
  that concern's `index.ts`, never through `src/index.ts`.
- `lib-has-no-jsx` — a concern's `lib/` may name React types but not import
  React, nor `react-dom`, for values.
- `kit-knows-no-product` — nothing here imports `@oppenheimer/frontend-consumer`,
  any other product package or `@oppenheimer/api-client`.
- `kit-knows-no-app` — nothing here imports `apps/`.
- `resolves` — every import leads to a file, so none goes by an app's alias
  (`@/…`) or to what a package does not export.

`pnpm check:structure` holds the rest of a concern's shape: its kind
directories, its `index.ts` with no other file beside it, a `use-*` name in
`hooks/` and no `.tsx` in `lib/`. It refuses a file beside `src/index.ts`, except
a `*.spec-support.ts`, since no rule on the layers reads one.
