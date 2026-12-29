# @oppenheimer/frontend-mobile

What the Expo app, `apps/mobile`, shares below their routes: the persisted query client, secure storage
and MMKV, form plumbing, i18n, theming, the sign-in chrome,
error boundaries, the tab chrome and analytics. It is source-exported (`main` points at `src/index.ts`) and compiled
by each app's Metro bundler, with a subpath export per concern.

The kit is organised by concern — `src/<concern>/<kind>/`, where a kind is
`components/`, `hooks/` or `lib/`, and in `auth` also `forms/` or `screens/` — and
the concerns are layered: `platform`, `theme`, `forms` and `analytics` are leaves,
`i18n` and `layout` build on them, and `auth` sits on top. The kit imports `@oppenheimer/design-system-mobile` and
`@oppenheimer/frontend-core`, never a product package.

Two modules run code when imported and are imported for that alone:
`@oppenheimer/frontend-mobile/polyfills` (first line of the entry file) and
`@oppenheimer/frontend-mobile/i18n` (first line of the root layout). Both are
listed in `package.json` `sideEffects`.

## What it exports

From the root and from the matching subpath (`./analytics`, `./auth`,
`./forms`, `./i18n`, `./layout`, `./platform`, `./theme`):

- **platform** — `createQueryPersistence` (a `QueryClient` plus MMKV-backed
  `persistOptions`), `ExpoSecureStoreService`, `storage` (preferences, in MMKV).
- **forms** — `useZodResolver` and `FormField`; translated API failures come
  from `@oppenheimer/frontend-core/react` and are re-exported for compatibility.
- **i18n** — the i18next instance, `LOCALE_STORAGE_KEY`, `setLocale`,
  `LanguageSwitcher`.
- **theme** — `THEME`, `NAV_THEME`.
- **auth** — the sign-in chrome of the phone app, mirroring
  `@oppenheimer/frontend-web`'s concern of the same name: `AuthLayout`, the
  `Auth*` primitives (title, subtitle, divider, note, form error, …),
  `PasswordInput`, `SocialLoginButtons`, the sign-in and password forms, and the
  accounts signed in on the phone.
- **layout** — `ErrorBoundary`, `AppErrorFallback`, `ScreenErrorFallback`. The
  boundary logs what it catches to the console and reports it nowhere: neither
  Expo app gets error reporting from this package.
- **analytics** — `ScreenViewTracker`.
- **tailwind-config** — the package-owned NativeWind content glob, exported
  separately for app Tailwind configs.

## How to use it

`apps/mobile/lib/query.ts` builds the persisted client, naming the product's
features that may be stored, beside the kernel's own and any read marked
`PERSIST_META`. Nothing else is:

```ts
import { CONSUMER_PERSISTED_FEATURES } from '@oppenheimer/frontend-consumer/react';
import { createQueryPersistence } from '@oppenheimer/frontend-mobile';

export const { queryClient, persistOptions } = createQueryPersistence({
  persistedFeatures: CONSUMER_PERSISTED_FEATURES,
});
```

`apps/mobile/app/_layout.tsx` imports the i18n bootstrap for its side effect
and then the rest by name:

```tsx
import '@oppenheimer/frontend-mobile/i18n';
import {
  AppErrorFallback,
  ErrorBoundary,
  NAV_THEME,
  ScreenErrorFallback,
  ScreenViewTracker,
} from '@oppenheimer/frontend-mobile';
```

`apps/mobile/index.ts` starts with `import '@oppenheimer/frontend-mobile/polyfills'`
— a polyfill imported second is a polyfill that did nothing.

## How to run it

```bash
pnpm --filter @oppenheimer/frontend-mobile lint   # biome check src/
pnpm --filter @oppenheimer/frontend-mobile test   # vitest run
pnpm --filter @oppenheimer/frontend-mobile arch   # concern layering
```

## Depends on / used by

Depends on `@oppenheimer/design-system-mobile`, `@oppenheimer/frontend-core` and
`@oppenheimer/translations`; React Native, Expo, MMKV, TanStack Query, i18next and
React Hook Form are peer dependencies the app provides. Used by `apps/mobile`.
