# @oppenheimer/mobile

Oppenheimer on a phone (0.5, `product/design/clients/mobile.md`), drawn from
the version-1 export's `Mobile.dc.html`. Today it is the shell: the welcome
screen (a social provider through a deep link, or email), email sign-in,
password reset, and the signed-in app: Plan, Sessions and Employees in the
system's tab bar, and Automations and Pull requests in a menu drawer that
slides in from the left (the menu button on every tab), with Account a sheet
from the avatar at the drawer's foot. Account is real (who is signed in,
light or dark, language, sign out); Pull requests says it is coming.
Signing up works here too: Create account, then the workspace step and
Ready (`app/onboarding/`); GitHub and the first host are added from the
console on the computer.

## Stack

- Expo with expo-router (file routes in `app/`); **expo-dev-client only** —
  Expo Go cannot load this app's native modules
- NativeWind with `@oppenheimer/design-system-mobile`
- TanStack Query, its cache persisted to MMKV
- i18next over `@oppenheimer/translations`
- React Hook Form with `zodResolver` over schemas from `@oppenheimer/shared`
- Better Auth Expo client, session stored in expo-secure-store

## Run it

Configuration comes from the **root `.env`**, loaded in `app.config.ts`. The
API base is `EXPO_PUBLIC_API_URL` (default `http://localhost:3001`) and the deep
link scheme is `EXPO_PUBLIC_MOBILE_SCHEME` (default `oppenheimer`), which must match
`MOBILE_SCHEME` on the API. The API trusts no app scheme unless `MOBILE_SCHEME`
is set, so a deployment the app signs in to sets it (the root `.env.example`
does, for local development).

```bash
pnpm docker:dev                          # Postgres + Redis
pnpm --filter @oppenheimer/api dev             # the API this app talks to
pnpm --filter @oppenheimer/mobile prebuild     # regenerate ios/ and android/
pnpm --filter @oppenheimer/mobile ios          # or: android
pnpm --filter @oppenheimer/mobile dev          # Expo dev client, --clear
pnpm --filter @oppenheimer/mobile lint         # Biome + tsc --noEmit
pnpm --filter @oppenheimer/mobile test         # Vitest
pnpm --filter @oppenheimer/mobile arch         # dependency-cruiser
pnpm --filter @oppenheimer/mobile build:dev    # EAS build (development profile)
pnpm --filter @oppenheimer/mobile release:ios  # EAS production build + TestFlight submit
```

## Publish to TestFlight

iOS builds ship to TestFlight through **EAS Build** and **EAS Submit** (`eas.json`).
The marketing version (`CFBundleShortVersionString`) comes from this
`package.json`'s `version`, and EAS auto-increments the iOS build number
(`CFBundleVersion`) remotely (`appVersionSource: "remote"`).

**A new version** is a bump of `version` in this `package.json`, by hand or
through a changeset, merged to `main`. `.github/workflows/release-mobile.yml`
lints and tests `@oppenheimer/mobile`, builds the iOS app on EAS, submits the
finished build to TestFlight, and tags `mobile-v<version>` once the upload
succeeds. Running the workflow manually (`workflow_dispatch`) ships a fresh
build number on TestFlight even when `version` did not change. From a local
checkout, `pnpm --filter @oppenheimer/mobile release:ios` does the same: its
`--auto-submit` submits the build that command made. To resubmit a finished
build, name it: `pnpm --filter @oppenheimer/mobile submit:ios <build-id>`
(never "the latest", which can be another run's build).

**Once, before the first TestFlight build:**

1. On the API deployment the phone talks to (for example `/srv/oppenheimer/config/api.env`),
   set `MOBILE_SCHEME=oppenheimer` so Better Auth trusts OAuth and
   password-reset deep links back into the app.
2. In the Apple Developer portal, register a unique **App ID** (for example
   `com.<you>.oppenheimer`), and in **App Store Connect** → **Apps** → **New App**
   create the iOS app for that bundle identifier. Note its numeric **Apple ID**
   under **App Information** (`APPLE_ASC_APP_ID`).
3. Build the workspace packages that `app.config.ts` imports, log in to Expo,
   and link this directory to an EAS project:
   ```bash
   pnpm turbo run build --filter=@oppenheimer/mobile^...
   pnpm dlx eas-cli@28 login
   cd apps/mobile && pnpm dlx eas-cli@28 init
   ```
   Put the printed project UUID and your bundle identifier into the root `.env`
   so `app.config.ts` picks them up for every local `eas` command:
   ```dotenv
   EAS_PROJECT_ID=<uuid>
   MOBILE_IOS_BUNDLE_ID=com.<you>.oppenheimer
   ```
4. Set the production build variables in EAS's `production` environment so the
   EAS cloud build worker bakes your live server URL and bundle identifier into
   the bundle (`.env` is gitignored and never uploaded to EAS):
   ```bash
   cd apps/mobile
   pnpm dlx eas-cli@28 env:set --environment production --name EXPO_PUBLIC_API_URL --value https://<your-host> --visibility plaintext
   pnpm dlx eas-cli@28 env:set --environment production --name EXPO_PUBLIC_WEB_URL --value https://<your-host> --visibility plaintext
   pnpm dlx eas-cli@28 env:set --environment production --name EXPO_PUBLIC_MOBILE_SCHEME --value oppenheimer --visibility plaintext
   pnpm dlx eas-cli@28 env:set --environment production --name MOBILE_IOS_BUNDLE_ID --value com.<you>.oppenheimer --visibility plaintext
   pnpm dlx eas-cli@28 env:set --environment production --name EAS_PROJECT_ID --value <uuid> --visibility plaintext
   ```
5. Run the first build and submission interactively from your machine so EAS
   creates and stores your Apple Distribution Certificate, Provisioning Profile
   and App Store Connect API Key:
   ```bash
   pnpm --filter @oppenheimer/mobile release:ios
   ```
   Once Apple finishes processing the build, open App Store Connect →
   **TestFlight** and add yourself to an **Internal Testing** group (no App
   Review wait for internal testers).
6. To let GitHub Actions ship every version bump automatically, create an Expo
   robot/access token (`https://expo.dev/settings/access-tokens`) and add it to
   the repository's Actions settings as secret `EXPO_TOKEN`, along with
   repository variables `EAS_PROJECT_ID`, `MOBILE_IOS_BUNDLE_ID`,
   `APPLE_ASC_APP_ID` (the numeric Apple ID from step 2, unless committed as
   `submit.production.ios.ascAppId` in `apps/mobile/eas.json`),
   `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_WEB_URL`, and
   `MOBILE_PUBLISH_ENABLED=true`. Tag the manually uploaded version
   (`mobile-v<version>`) so the workflow does not send it twice.

### Native builds across worktrees

The native app (the dev client) only changes when the native side does:
native dependencies, config plugins, `app.config.ts`, and the SVGs the icon
font is built from. Everything else is JavaScript that Metro serves. Xcode
keeps its build cache per folder, so every new worktree or clone used to start
with a full build. Two things now carry work over:

- **A build cache by fingerprint** (`build-cache.js`, `buildCacheProvider` in
  `app.config.ts`). `expo run:ios` on a simulator computes the project's
  fingerprint (`@expo/fingerprint`, with `fingerprint.config.js` adding the
  icon SVGs), which is the same in every checkout whose native side is the
  same, whatever its path. A Debug build is kept in
  `~/Library/Caches/oppenheimer/mobile-builds`, keyed by that fingerprint. A
  later checkout with the same fingerprint installs it and starts Metro,
  with no Xcode build. A native change gets a new fingerprint and builds
  once. The six most recently used builds are kept. Release builds (their
  JavaScript is inside the app) and Android (an APK is built for one
  device's ABI) always build.
- **ccache** (`expo-build-properties`, `ios.ccacheEnabled`) for the C, C++
  and Objective-C a native build compiles, when `ccache` is on the PATH at
  `pod install` (`brew install ccache`, then `prebuild`). It speeds up a
  rebuild in the same folder after `prebuild --clean`. Swift is not cached.

Reviewing a stack of pull requests needs one build per native change, not
one per pull request: check out each, `pnpm install`, `pnpm --filter
@oppenheimer/mobile ios`, and the ones that share a fingerprint start in
seconds. To build a fingerprint again, delete its entry from that folder
(`--no-build-cache` cleans the Xcode build but still takes a kept one).

## Layout

```
index.ts               # the nitro-fetch polyfill first, then expo-router/entry
app/                   # expo-router routes: a default export that mounts a screen
├── _layout.tsx        # providers, theme vars, error boundaries, AuthGate
├── (auth)/            # welcome, login (email), register, forgot-password, reset-password
├── onboarding/        # workspace (name it, claim its address), ready
└── (app)/             # (tabs)/: plan, index (sessions), employees; automations/, pull-requests (from the menu drawer); account (a sheet)
features/              # <module>/{screens,sections,dialogs,forms,components,hooks,lib,__tests__}
lib/                   # configuration only: oppenheimer.ts, auth-client.ts, query.ts
app.config.ts          # Expo config — the source of truth for native
build-cache.js         # native builds kept by fingerprint, shared by every checkout
fingerprint.config.js  # what the fingerprint hashes beyond what it finds itself
native-sources.js      # inputs baked into the binary, shared by app.config.ts and the fingerprint
metro.config.js, tailwind.config.js, global.css
```

## Where the shared code lives

- UI and native glue — `FormField`, `useZodResolver`,
  `ErrorBoundary`, `ScreenViewTracker`, `NAV_THEME`, `TabScreen`, `TabPlaceholder`,
  `createQueryPersistence`, `ExpoSecureStoreService` — are in
  `@oppenheimer/frontend-mobile` (`packages/frontend/mobile`).
- Primitives are in `@oppenheimer/design-system-mobile`.
- Domain logic is in `@oppenheimer/frontend-core` (session, users, user settings,
  capabilities, analytics) and `@oppenheimer/frontend-consumer` (api-tokens,
  organizations, profile). This app loads the consumer product and never the
  admin one.

## More

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — the layers, the kind table, the
  route contract, the render rules, what the checkers enforce.
- [`AGENTS.md`](./AGENTS.md) — the short version for agents.
