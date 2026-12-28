# @oppenheimer/frontend-mobile — concerns, layered

The mobile kit is what `apps/mobile` shares below
their routes. Its top level is **concerns**, not kinds: `src/<concern>/<kind>/`,
where the kinds are the ones a feature has (`components/`, `hooks/`, `lib/`,
and in `auth` also `forms/` and `screens/`: the sign-in, forgot-password and
reset-password forms and the two screens both mobile apps mount). Most of what
is here is glue — native modules, storage, a bundler-level bootstrap — so
`lib/` is the largest kind, and there is no `dialogs/`.

The package is source-exported: `main`, and one subpath per concern
(`./analytics`, `./auth`, `./forms`, `./i18n`, `./layout`, `./platform`,
`./theme`, plus `./polyfills`), all pointing into `src/`. Metro
compiles it with the app.

## The concerns

| Concern | What it holds | Layer |
| --- | --- | --- |
| `platform` | `createQueryPersistence`, `ExpoSecureStoreService` (keys made storable: the kernel scopes them `<user id>:<key>`), the MMKV preferences store (`storage`), `deviceAccounts` (the accounts signed in on the phone, one cookie each in the secure store; also its own subpath, `./device-accounts`, light enough for a Node test), the fetch polyfills | leaf |
| `theme` | `THEME` (the NativeWind variable sets), `NAV_THEME` for React Navigation | leaf |
| `forms` | `useZodResolver`, `FormField` (a `Controller` field with its label and error) | leaf |
| `analytics` | `ScreenViewTracker` | leaf |
| `i18n` | the i18next instance, `LOCALE_STORAGE_KEY`, `setLocale`, `LanguageSwitcher`, and — re-exported from `@oppenheimer/frontend-core` — `useLocale` and the date formatters; it reads `platform`'s MMKV store for the saved locale | middle |
| `layout` | `ErrorBoundary` (it logs what it catches to the console), `AppErrorFallback`, `ScreenErrorFallback` (optional title, message and retrying state) | middle |
| `auth` | the sign-in chrome: `AuthLayout`, `BrandLogo`, the `Auth*` primitives, `PasswordInput`, `PasswordRequirements`/`PasswordChecklist`, `SocialLoginButtons`, `SignOutButton` (owns `useLogout`), `DeviceAccountRow`, `useDeviceAccounts` and `useDeviceAccountMove`; `LoginForm`, `ForgotPasswordForm`, `ResetPasswordForm`; `ForgotPasswordScreen`, `ResetPasswordScreen` | top |

`auth` is the one concern on top, and it is on top because it is the one that
composes: it frames a screen with the wordmark, the theme pill and the
language switch, so it reaches `theme`, `forms` and `i18n` at once. It is the
mobile half of `@oppenheimer/frontend-web`'s concern of the same name — same names,
same type ramp, same rhythm — so a change to how sign-in looks is one decision
made twice rather than two designs drifting apart.

The lists live in [`.dependency-cruiser.cjs`](.dependency-cruiser.cjs),
which passes them to `packages/tsconfig/depcruise/frontend-kit.cjs`.

## The layering, and why

A leaf may import the packages below the kit, such as
`@oppenheimer/design-system-mobile` and `@oppenheimer/frontend-core`, and no
other concern, not even another leaf (`leaves-import-no-leaf`). A middle
concern may import a leaf, and `auth` on top may import anything below it.
Nothing imports upwards.

The rule exists for the reason it exists on web: the concern everyone reaches
for — here `platform`, with storage and the query client in it — must stay at
the bottom. If `platform` imported `i18n` for a message or `layout` for a
fallback screen, every app file would pull the whole kit in through the one
import it cannot avoid, and a unit test of a storage wrapper would need
i18next initialised. Keeping the arrows pointing down keeps
`createQueryPersistence` a function you can call in isolation.

## Concerns meet at their index

`src/<concern>/index.ts` is the concern's public surface. A concern imports
another through that file only — `import { storage } from '../../platform'`
in `src/i18n/lib/i18n.ts`, never `'../../platform/lib/mmkv'`.
`concerns-meet-at-their-index` fails on the second form.

## The query cache

`createQueryPersistence` (`src/platform/lib/query.ts`) is the mobile half of
the kernel's persistence policy. It builds a `QueryClient` from
`defaultQueryClientOptions`, wraps MMKV (`oppenheimer.query-cache`) in a
`createAsyncStoragePersister`, and takes the version from
`Constants.expoConfig?.version`, so a new build or an OTA update starts from
a clean cache instead of hydrating stale response shapes. Only the features the
app names are stored, beside the kernel's own:

```ts
export const { queryClient, persistOptions } = createQueryPersistence({
  persistedFeatures: CONSUMER_PERSISTED_FEATURES,
});
```

Tokens never come near it: they live in `ExpoSecureStoreService`, which the
app binds as the kernel's `storage`.

## Imports that run code

Two files do work when imported, and both are named in `sideEffects`:

- `@oppenheimer/frontend-mobile/polyfills` (`src/platform/lib/polyfills.ts`)
  replaces `fetch`, `Headers`, `Request` and `Response` with
  `react-native-nitro-fetch`. It is the first line of `apps/mobile/index.ts`:
  a polyfill imported second is a polyfill that did nothing.
- `@oppenheimer/frontend-mobile/i18n` (`src/i18n/lib/i18n.ts`) initialises i18next
  with the device locale and the saved preference. It is the first line of
  `apps/mobile/app/_layout.tsx`, before any screen renders a string.

`ScreenViewTracker` is the same idea in component form: Expo Router emits
nothing an analytics provider can observe, so the tracker renders `null` and
exists only so `usePageView(usePathname())` runs inside `OppenheimerProvider`. The
root layout mounts it beside the app's content.

## Where caught errors go

The kit names no error-reporting vendor. `ErrorBoundary` logs what it catches
with `console.error`, the error itself among the arguments, and that is all it
does with it. An app that sends errors somewhere does that in a file of its
own, imported by its entry file, and picks them up there. Nothing here reports
errors for an app, so neither Expo app inherits a reporter from this package.

## Add a concern

1. `mkdir src/<concern>` and, inside it, only the kind directories it needs:
   `components/`, `hooks/`, `lib/`. No sub-directories.
2. Write `src/<concern>/index.ts` naming each public export.
3. Add `export * from './<concern>'` to `src/index.ts` and a
   `"./<concern>": "./src/<concern>/index.ts"` entry to `package.json`
   `exports`.
4. Put the concern in `leaves`, `middle` or `top` in
   [`.dependency-cruiser.cjs`](.dependency-cruiser.cjs).
5. Add its row to the table above, what it holds and its layer, and its line to
   `README.md`, "What it exports".
6. If a file runs code at import, add it to `sideEffects`.
7. `pnpm --filter @oppenheimer/frontend-mobile arch lint test`.

## What `pnpm arch` enforces

- `no-circular` — no import cycles, counting value imports only.
- `leaves-stay-leaves` — `platform`, `theme`, `analytics`, `forms` never
  import `i18n`, `layout` or `auth`.
- `leaves-import-no-leaf` — a leaf never imports another leaf.
- `middle-below-top` — `i18n` and `layout` never import `auth`, nor each
  other.
- `concern-has-a-layer` — a concern is a leaf, in the middle or on top.
- `concerns-meet-at-their-index` — a concern reaches another only through
  that concern's `index.ts`, never through `src/index.ts`.
- `lib-has-no-jsx` — a concern's `lib/` may name React types but not import
  React, nor `react-dom`, for values.
- `kit-knows-no-product` — nothing here imports `@oppenheimer/frontend-consumer`,
  `@oppenheimer/frontend-admin` or `@oppenheimer/api-client`.
- `kit-knows-no-app` — nothing here imports `apps/`.
- `resolves` — every import leads to a file, so none goes by an app's alias
  (`@/…`) or to what a package does not export.

`pnpm check:structure` holds the rest of a concern's shape: its kind
directories, its `index.ts` with no other file beside it, a `use-*` name in
`hooks/` and no `.tsx` in `lib/`. It refuses a file beside `src/index.ts`, except
a `*.spec-support.ts`, since no rule on the layers reads one.
