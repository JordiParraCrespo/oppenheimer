/**
 * @oppenheimer/frontend-mobile — the phone app's kit: what its routes and features build on.
 *
 * Organised by concern, each with only the kind directories `components/`,
 * `hooks/` and `lib/`, and `auth` also with `forms/` and `screens/`. `platform`,
 * `theme`, `forms` and `analytics` are leaves; `i18n` builds on `platform` and
 * `layout` on `theme`.
 * Nothing here imports a product package.
 *
 * `auth` is the one concern on top: it is the chrome of the sign-in screens,
 * and it reaches down into `platform`, `forms` and `layout`.
 *
 * Two modules run code at import time and are imported for that on their own:
 * `@oppenheimer/frontend-mobile/polyfills` (first thing in the entry file) and
 * `@oppenheimer/frontend-mobile/i18n` (first thing in the root layout).
 */
export * from './analytics';
export * from './auth';
export * from './forms';
export * from './i18n';
export * from './layout';
export * from './platform';
export * from './theme';
