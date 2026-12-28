# @oppenheimer/web

The console: sign-up and sign-in, the first-run flow, and then a rail that
switches between its lists (Inbox, Employees, Sessions, Automations, Plan,
Analytics), each with its sidebar beside the page that is open. A session's
page is its terminal, or its chat. Settings is its own chrome beside the
console, a page for each thing it holds (hosts, agents, repositories, mail and
others). The account menu at the foot of the sidebar holds the device's
accounts, appearance, language, Settings and log out.

## Stack

- Vite SPA, built to static assets and served by nginx in Docker
- TanStack Router (file routes in `src/routes/`, tree generated into
  `src/routeTree.gen.ts`) and TanStack Query, persisted to `localStorage`
- Tailwind CSS v4 with `@oppenheimer/design-system-web`
- react-i18next over `@oppenheimer/translations`; only the default locale is bundled
- React Hook Form with the kit's `useZodResolver` over schemas from
  `@oppenheimer/shared`
- Better Auth browser client (cookie session) via `@oppenheimer/auth`

## Run it

Configuration comes from the **root `.env`** — `envDir` in `vite.config.ts`
points at the repo root, and a `.env` in this directory is deliberately not
read. The dev server proxies `/api` to the API, so the session cookie stays
same-origin; set `VITE_API_URL` only when the API is on another origin.

```bash
pnpm docker:dev                     # Postgres + Redis
pnpm --filter @oppenheimer/api dev        # the API this app talks to
pnpm --filter @oppenheimer/web dev        # http://localhost:3000
pnpm --filter @oppenheimer/web build      # tsc -b && vite build
pnpm --filter @oppenheimer/web preview
pnpm --filter @oppenheimer/web test       # Vitest
pnpm --filter @oppenheimer/web lint
pnpm --filter @oppenheimer/web arch       # dependency-cruiser
pnpm --filter @oppenheimer/e2e e2e:web    # Playwright, against a live API
```

## Layout

```
units.cjs                 # what a unit lets others import, and which of its private files read data
src/
├── main.tsx, app.tsx     # bootstrap, router, the single <Toaster />
├── routes/               # Route + a mount, under 120 lines each
├── <module>/             # sessions/, hosts/, …: screens, tables, dialogs and other units, and what they share
├── providers/            # oppenheimer-provider.tsx, query-provider.tsx, console-dialogs.tsx
├── lib/                  # configuration only: oppenheimer.ts, auth-client.ts, nav.ts, console.ts
├── styles/
└── types/
public/
├── theme-init.js         # applies the stored theme before first paint
└── session-preload.js    # starts the session lookup before the bundle parses
```

## Where the shared code lives

- UI and browser glue below the routes — `AppShell`, `ConfirmDialog`,
  `useZodResolver`, `dateFormatter` — are in
  `@oppenheimer/frontend-web` (`packages/frontend/web`).
- Primitives are in `@oppenheimer/design-system-web`.
- Domain logic is in `@oppenheimer/frontend-core` (sign-in, the device's
  accounts, users, their settings, feature flags and others) and
  `@oppenheimer/frontend-consumer` (sessions, hosts, projects, tasks, bots and
  others).

## More

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — the layers, a module's
  layout, the route contract, the render rules, what the checkers enforce.
- [`AGENTS.md`](./AGENTS.md) — the short version for agents.
