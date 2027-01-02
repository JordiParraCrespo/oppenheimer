# apps/mobile Architecture — routes compose, features contain

`apps/mobile` is the consumer product's native app: Expo with expo-router. It
owns its routes and its features and nothing else; every line of domain logic
and every component a second Expo app could want lives below it, in a package.

This document is the source of truth for the app. `.dependency-cruiser.cjs`,
`scripts/checks/frontend/structure.mjs` and the scoped rule file
`.agents/rules/frontend-architecture.md` enforce what is described here. When
they disagree, fix the code or update both together. The tier-wide model is
[`packages/frontend/ARCHITECTURE.md`](../../packages/frontend/ARCHITECTURE.md).

## The layers

```
  index.ts                        polyfills, then expo-router/entry
  app/                            expo-router file routes
      │                           a default export that mounts a screen
      ▼
  features/<module>/              screens sections dialogs forms
      │                           components hooks lib __tests__
      ├──────────────► @oppenheimer/frontend-mobile     the mobile platform kit
      │                  ErrorBoundary, ScreenViewTracker, NAV_THEME,
      │                  TabScreen, createQueryPersistence,
      │                  ExpoSecureStoreService, FormField, useZodResolver
      │                       │
      │                       ▼
      │                @oppenheimer/design-system-mobile  NativeWind + rn-primitives
      │
      ├──────────────► @oppenheimer/frontend-consumer   sessions, bots, tasks, automations,
      │                                  organizations, profile
      │                       │
      └──────────────► @oppenheimer/frontend-core       auth, users, user-settings,
                              │                   capabilities, analytics, OppenheimerApp
                              ▼
                       @oppenheimer/api-client, @oppenheimer/shared
```

Imports run one way down that list. A feature never imports another feature;
the kit is imported by its package name (or one of its two side-effect
subpaths, `@oppenheimer/frontend-mobile/polyfills` and `/i18n`), never by a path into
its `src/`; this app loads `@oppenheimer/frontend-consumer` and would fail
`pnpm arch` for touching `@oppenheimer/frontend-admin`.

## The anatomy of a feature

`features/<module>/` holds kind directories and nothing else — no `index.ts`,
no sub-directory inside a kind.

| Kind | What goes there | Fetch? | Router? | Example in this app |
| --- | --- | --- | --- | --- |
| `screens/` | the page body a route mounts | yes | yes | `auth/screens/login.tsx` |
| `sections/` | a pane, a card group, a list | yes | yes | `automations/sections/automations-list.tsx` |
| `dialogs/` | one sheet or modal per file, owning its mutation | yes | yes | — none yet in this app |
| `forms/` | React Hook Form over a shared Zod schema; props in, `onSubmit` out | no | no | `auth/forms/register-form.tsx` |
| `components/` | entity UI: a row, a header, a pill | no | no | `sessions/components/session-row.tsx` |
| `hooks/` | `use-*.ts` over queries and UI state; the only home of an effect | yes | yes | `automations/hooks/use-run-now.ts` |
| `lib/` | types, mappers, constants; no JSX | no | no | `sessions/lib/session-filters.ts` |
| `__tests__/` | Vitest specs | — | — | — |

File names are kebab-case and do not repeat the kind: the directory says it
(`pnpm check:structure`).

`forms-and-components-stay-pure` and `lib-stays-pure` are the cruiser rules
behind the two "no" columns: the screen or section above them fetches and passes
the result down. On mobile that matters twice over — `register()` has no DOM ref to take, so a form is
`Controller` per field and nothing else.

## A route file composes

An expo-router file is a default-exported component that mounts a screen. There
is no `Route` object here; the router's surface is the file's path, the
`_layout.tsx` above it, and `Redirect` / `Tabs` / `Stack` inside a layout. It
may read a feature's `lib/`, may not reach into `forms/`, `components/` or
`hooks/`, and stays under 120 lines.

```tsx
// app/(auth)/login.tsx
import { LoginScreen } from '../../features/auth/screens/login';

export default function LoginRoute() {
  return <LoginScreen />;
}
```

`app/index.tsx` is the one route with logic: it reads `useAuthState()` and
redirects to `(app)` or `(auth)/welcome`. `app/(app)/_layout.tsx` declares the
screens pushed over the tabs and the menu drawer, `app/(app)/(tabs)/_layout.tsx`
the tabs. `app/_layout.tsx` is the composition root — the providers, the theme
vars, the error boundaries, the `AuthGate`.

## Render rules

- **State lives in the lowest component that reads it.** `LoginScreen` owns the
  submit error it shows; the kit's `LoginForm` owns the field state; `SessionRow`
  owns nothing but its props.
- **Subscribe at the leaf.** A `useWatch` takes `control` and runs in the
  component that shows the value, never in the screen above it.
- **An effect synchronises with something outside React, and says what.** Biome
  forbids `useEffect` outside `hooks/`, the root layout included, and
  `effect-sets-state` (`pnpm check:practices`) refuses what one sets or fetches
  as it runs.
- **The React Compiler is on** (`experiments: { reactCompiler: true }` in
  `app.config.ts`). No `useMemo`, `useCallback` or `memo` outside `hooks/`;
  Biome forbids the import.
- **One component per file.** Biome's `noNestedComponentDefinitions` is on.

## Add a feature

`scripts/scaffold/feature.mjs` writes modules of the console alone, so a feature
here is made by hand. Copy the shape of `features/automations/`: a screen
(`screens/automations.tsx`), the section it composes, which reads
(`sections/automations-list.tsx`), and the row it draws
(`components/automation-row.tsx`). Then add a route under `app/` that mounts the
screen, a `Stack.Screen` in `app/(app)/_layout.tsx` for one pushed over the tabs
or an entry of `SECTIONS` in `app/(app)/(tabs)/_layout.tsx` for a tab, and the
translation keys.

A feature takes the name of a module: a folder of
`packages/frontend/core/src/modules` but `core`, or of
`packages/frontend/consumer/src/modules`. Anything else has to become a module
of `@oppenheimer/frontend-consumer` first.

## What the checkers enforce

`pnpm --filter @oppenheimer/mobile arch` (`.dependency-cruiser.cjs` over
`packages/tsconfig/depcruise/frontend-app.cjs`, across `app features lib`):

- `no-circular` — no import cycles, type-only edges excepted.
- `features-are-islands` — a feature never imports another feature.
- `features-below-routes` — a feature never imports a route.
- `app-lib-below-features` — nor does `lib/`, which every feature reads, and it
  imports no feature either: through it one would reach another.
- `routes-compose` — a route never imports a feature's `forms/`, `components/`
  or `hooks/`.
- `forms-and-components-stay-pure` — neither touches the query port or
  `expo-router`, nor imports a section or a screen.
- `lib-stays-pure` — neither does a feature's `lib/`, types excepted.
- `lib-has-no-jsx` — a feature's `lib/` imports `react` and `react-dom` for types only.
- `features-query-through-the-product` — a feature never imports
  `@tanstack/react-query` or `@oppenheimer/api-client` outside its tests; it
  reads and writes through the product package's hooks.
- `one-product-per-app` — this app is the consumer product and never loads
  `@oppenheimer/frontend-admin`.
- `kit-through-its-entry` — `@oppenheimer/frontend-mobile` by its package name or one
  of its published subpaths, never by a path into `src/`.

`pnpm check:structure` — feature names against the module lists above, the kind
directories, no barrel and no sub-directory inside a kind, what a file of each
kind is (a `use-*` name in `hooks/`, no markup in `lib/`, a sheet in `dialogs/`,
a spec in `__tests__/`, a form or a component that calls no hook which reads),
one component per file, no query that a screen holds for its one section, the
120-line route cap, no code outside `app/`, `features/`, `lib/`, `__tests__/` and `index.ts` but
for settings and declarations, the `lib/` allowlist, no app file whose basename the
kit already ships,
no `refetchInterval`, a section that says when its Suspense read fails later,
and that this app carries a README, an AGENTS.md linking a rule file, and this
document.

`pnpm check:practices` — the rules of `.agents/rules/` that a script can see: a
form that loses what was typed, a limit written a second time, a condition on a
record that two screens decide. Each is a file in an area of `scripts/practices/`.

Biome (`overrides` in `biome.json`) — no `useEffect` outside `hooks/`, no
`useMemo`/`useCallback`/`memo` outside `hooks/`, no nested components.

## What is deliberately per-app

`lib/` holds configuration, never helpers: `oppenheimer.ts`, `auth-client.ts`,
`query.ts`. Any other file fails `check:structure`.

- **`oppenheimer.ts`** — `OppenheimerApp.create({ modules: consumerModules })` with the
  kit's `ExpoSecureStoreService`, and the platform (`ios` or `android`) and
  build version the API targets feature flags on. Loading the consumer modules
  is what makes this app that product.
- **`auth-client.ts`** — Better Auth with `expoClient({ scheme, storagePrefix:
  'oppenheimer', storage: SecureStore })`. `signInSocial`
  passes `requestSignUp: intent === 'sign-up'`, so only the Create account
  screen lifts the API's `disableImplicitSignUp`; signing in never creates an
  account. `webUrl` (`EXPO_PUBLIC_WEB_URL`) is the console, for Terms, Privacy
  and the workspace address's host. The scheme comes from
  `EXPO_PUBLIC_MOBILE_SCHEME` (default `oppenheimer`) and must match `app.config.ts`
  and `MOBILE_SCHEME` on the API, or the OAuth and password-reset deep links do
  not resolve back into the app. The API has no default: unset, it trusts no
  app scheme at all. A sign-out the server does not confirm rejects and puts
  back the cookie the Expo plugin cleared before sending it, so the person
  stays signed in and can try again. `getAuthHeaders` sends the stored cookie, since
  there is no browser to do it.
  Several accounts can be signed in on the phone at once (the kit's
  `deviceAccounts`): the Expo plugin's storage is bound to the active
  account's own keys, so each account keeps one session cookie in the secure
  store and the active one is the only cookie any request carries, with its
  id in `X-Oppenheimer-Account` beside it. The kernel's account
  (`app.activeAccount`) is the one source of which account the app acts as;
  the phone hands it `mobileDeviceAccounts` to list and sign out its accounts
  from that store (the API's façade reads a browser's cookie jar, which the
  phone does not keep), and the cookie follows the kernel's account on every
  change. Adding an account, and going back to one from the welcome screen,
  move the phone's own slot (`useDeviceAccountMove`) and read the session
  again. `WorkspaceGate` draws the account's screens only once the session
  has been read as the kernel's account, keyed by it, so nothing of the
  previous account stays mounted and nothing is dropped from under the next.
- **`query.ts`** — `createQueryPersistence({ persistedFeatures:
  CONSUMER_PERSISTED_FEATURES })`. Only the features the consumer product lists
  reach the on-device MMKV cache; credentials and the profile never do.
