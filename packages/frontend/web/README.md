# @oppenheimer/frontend-web

The web platform kit: what `apps/web` builds on below its routes — the
authenticated shell, the auth chrome, page
layout, form plumbing, theming, i18n, analytics and browser glue. It is
source-exported (`main` points at `src/index.ts`), so the app's Vite build
compiles it and tree-shakes what it does not use.

The kit is organised by concern, not by kind: `src/<concern>/<kind>/`, with only
the kind directories it needs of `components/`, `dialogs/`, `hooks/` and `lib/`.
A concern imports another only through that concern's `index.ts`, and the
concerns are layered — `platform`, `theme`, `i18n`, `analytics`,
`error-reporting`, `forms`, `markdown`, `dictation`, `chat`, `desktop`, `visual`,
`stats` and `launch` are leaves, `layout` and `pairing` build on them, `shell`
and `auth` sit on top. The kit imports the
design system and `@oppenheimer/frontend-core`, never a product package: a
component that needs a product hook belongs to a module of an app, not kit.

## What it exports

Everything is re-exported from the package root (`src/index.ts`), one
`export *` per concern. Each concern's `index.ts` is its catalog; this list
names the concern and what to reach for first.

- **shell** — `AppShell`, the authenticated frame (sidebar, top bar, user
  menu and command palette are its parts).
- **auth** — `AuthLayout`, the split screen around sign-in and onboarding.
- **layout** — `QueryState`, the boundary of a Suspense read, its loading,
  failed and loaded states as composed slots (`QueryState.Pending`, `.Error`
  with Try again, `.Data` around the component that reads); `ConfirmDialog`
  for the destructive confirm.
- **forms** — `ErrorAlert` for an inline failure and `notifySuccess(key)` for
  a success toast (a `toasts.*` key, so its copy lives in one place; when to
  toast is `.agents/rules/frontend-ui.md`). `useErrorMessage` itself comes
  from `@oppenheimer/frontend-core/react`.
- **markdown** — `Markdown`, someone else's markdown as elements (a pull
  request's description, a bot's reply), inside `Prose` or `ChatReply`.
- **launch** — the pickers a session is launched with, shared by New session and a task's Start session: `AgentSelect` (agent, model, effort), `PermissionSelect`, `BranchSelect`, with `effortChoiceFor`, `toBranchOptions` and `useModelFavourites`.
- **dictation** — `dictation={dictationSlots(useDictation(…))}` on any host
  that frames its own field, `DictationField` around a plain `Textarea`, the
  text in through `dictateInto` / `dictateIntoField`; the `voice` comes from
  `useVoiceDictation()` in the product package.
- **chat** — what both chat composers carry: `ChatUsage` (the context meter
  and its popover: the context, a subscription's 5-hour and weekly windows)
  and `ChatQueuedRow` (a message waiting for its turn on the composer).
- **desktop** — `DesktopView`, a host's own desktop, live; its `connect` comes
  from the product package.
- **visual** — `Visual`, what an agent shows in a chat (a chart, figures, a
  table, HTML), and `VisualPage`, a whole page of its HTML.
- **stats** — `StatChange`, `ListPager` and the bars, ticks and labels the
  statistics pages draw their charts from.
- **pairing** — `PairingChrome`, the column that pairs a machine.
- **theme** — `ThemeProvider`.
- **i18n** — `useLocale` and the formatters; `RelativeTime` for a "2 hours
  ago" that keeps moving; `useStartFailure`, why a session did not start, in
  the reader's language.
- **analytics** — `PageViewTracker`.
- **error-reporting** — `createWebErrorReportingClient`, Sentry for `OppenheimerApp.create({ errorReporting })`.
- **platform** — `LocalStorageService`, `sanitizeRedirect`.

`package.json` `sideEffects` names two files: `src/i18n/lib/i18n.ts` configures
i18next at import, and `src/markdown/lib/math.ts` loads KaTeX's stylesheet.

## How to use it

`apps/web/src/auth/screens/login/login-form.tsx` builds its form out of the
kit:

```tsx
import { AuthField, AuthFormFailure, useZodResolver } from '@oppenheimer/frontend-web';

const form = useForm<LoginDto>({
  resolver: useZodResolver(loginSchema),
});
```

`apps/web/src/routes/_authenticated.tsx` mounts the shell with the app's own
nav, and `apps/web/src/routes/_auth.tsx` mounts `AuthLayout` around both
halves of the first walk, each with its own guard below it. Always import by
package name; a path into `src/` fails `kit-through-its-entry` in the app's
own rules.

## How to run it

```bash
pnpm --filter @oppenheimer/frontend-web lint        # biome check src/
pnpm --filter @oppenheimer/frontend-web test        # vitest run
pnpm --filter @oppenheimer/frontend-web arch        # concern layering
pnpm --filter @oppenheimer/frontend-web typecheck   # tsc --noEmit; there is no build step
```

## Depends on / used by

Depends on `@oppenheimer/design-system-web`, `@oppenheimer/frontend-core`,
`@oppenheimer/shared` and `@oppenheimer/translations`; React, React Hook Form, i18next,
Zod and TanStack Query/Router are peer dependencies the app provides. Used
by `apps/web`.
