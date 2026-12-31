# @oppenheimer/frontend-consumer

The consumer product's domain, on top of the kernel. `sessions` (a worktree
with a terminal on a host), `projects` (the bodies of work sessions belong
to, with the defaults New session is prefilled with), `hosts` (the
machines the user owns), `bots`, `tasks`, `pull-requests`, `inbox` and the
others in `src/modules/` are the product; `organizations` (the personal workspace only — no roster, no
members, no invitations), `profile`
and `permissions` (the catalog OAuth consent names scopes from) are the account
chrome it keeps. Each module is an entity, an
error catalog, a repository over `@oppenheimer/api-client` and an InversifyJS
`ContainerModule`, plus a service where there is a use case to hold (sessions,
organizations, profile); `src/react/` turns `app.<module>` — the service, or
the repository when there is none — into
TanStack Query hooks. Like the kernel it is platform-free: no DOM, no router,
no platform kit.

The root entry loads without React or React Query installed; only `/react`
needs them.

An app becomes the consumer product by loading `consumerModules` into
`OppenheimerApp.create({ modules })`.

## What it exports

`@oppenheimer/frontend-consumer` (`src/index.ts`):

The barrel exports what an app uses and nothing more — `pnpm check:unused`
(knip) fails on an export nobody imports. Each module's error catalog and, where
a service fronts it, its repository stay inside the package.

- **di** — `consumerModules`, the container modules an app hands
  `OppenheimerApp.create`.
- **modules/hosts** — `HostEntity`, `HostPairing`, `HostState`,
  `HostsRepository`, `HostsModule`.
- **modules/projects** — `ProjectEntity`, `ProjectRepository`,
  `CreateProjectInput`, `UpdateProjectInput`, `ProjectRepositoryInput`,
  `shortName`, `ProjectsRepository`, `ProjectsModule`.
- **modules/installations** and **modules/automations** — their entities,
  `InstallationsRepository` / `AutomationsRepository` and modules.
- **modules/sessions** — `SessionEntity`, `CreateSessionInput`,
  `SessionAgent`, `SessionState`, `SessionsService`, `SessionsModule`,
  `isSessionNotFound`. The terminal's transport lives here too, with no
  platform in it: `SessionsService.openStream(id, window)` returns a
  `SessionStream` (the attach socket, its reconnect ladder, a fresh ticket per
  dial and the byte credit), and `createResizeCoalescer` sits beside it. The
  app only renders what the stream delivers.
  How a session's chat reads is here as well, in `chat/`: a turn as blocks
  (`blocksOf`, `foldedBlocks`), the calls that only look around, what waits
  for an answer (`pendingQuestion`, `permissionChoices`), the model and
  context it is on. An app draws them.
- **modules/chat** — what both chats share, with no repository of its own:
  `classifyTool` (a tool call's kind, chat item type, glyph name, name in
  words and target, for a coding agent's tools and a bot's), `toolIcon`,
  `humaniseToolName`, `isWebSearch`, `pageAddress`, `searchResults` (the pages a
  web search's output lists), `toolLine`, `todosOf` (a `TodoWrite` list, for both
  chats), and the per-kind builder the two adapters
  (`sessions/chat/session-chat-items.ts`, `bots/bot-chat-items.ts`) use to
  read their source into `@oppenheimer/shared/schemas/chat-item`.
- **modules/bots** — beside the entities, how a bot's chat reads, in
  `chat/`: the conversation as turns and which of them are drawn
  (`chatTurns`, `visibleTurns`), which events a chat shows
  (`bot-events.ts`), what a tool call did (`toolAction`) and what came of
  each wake (`wakeActivityOf`).
- **The other modules** (`analytics`, `artifacts`, `calendar`,
  `cloud-agents`, `inbox`, `mail`, `pull-requests`, `slack`, `tasks`,
  `telegram`, `voice`, `whatsapp`) — the same shape: entities or plain
  types, a repository, a `ContainerModule`. A rule of the product that needs no React is a plain
  function beside them: To do's day (`tasks/todo-day.ts`), what Start session
  sends (`tasks/start-session.ts`), the automation editor's draft
  (`automations/automation-draft.ts`), a host's preferences
  (`hosts/host-preferences.ts`), what waits on you in a project
  (`projects/project-work.ts`).
- **modules/organizations** — `OrganizationEntity`, `OrganizationsService`,
  `OrganizationsModule`, `isProvisionalSlug`.
- **modules/profile** — `ProfileEntity`, `UserSessionEntity`,
  `ProfileService`, `ProfileModule`.
- **modules/permissions** — `PermissionCatalog`, `PermissionsRepository`,
  `PermissionsModule`: the permission catalog OAuth consent names scopes from.

`@oppenheimer/frontend-consumer/react` (`src/react/index.ts`):

The named hooks the console imports — one `<module>.queries.ts` per module
behind them, `usePermissionCatalog` among them for OAuth consent — and
`CONSUMER_PERSISTED_FEATURES`, the plain-data prefixes an app lets into the
persisted query cache (nothing else is stored). Key factories stay in their files: nothing outside the
package names a key. The barrel is the catalog; it is not repeated here.

## How to use it

`apps/web/src/routes/_authenticated.tsx` reads the workspace list the shell
names:

```tsx
import { useOrganizations } from '@oppenheimer/frontend-consumer/react';

const organizations = useOrganizations();
const organization = organizations.data?.[0];
```

`apps/web/src/providers/query-provider.tsx` names the features whose reads
may reach the persisted cache:

```ts
import { CONSUMER_PERSISTED_FEATURES } from '@oppenheimer/frontend-consumer/react';

...createQueryPersistOptions(__APP_VERSION__, {
  persistedFeatures: CONSUMER_PERSISTED_FEATURES,
}),
```

## How to run it

```bash
pnpm --filter @oppenheimer/frontend-consumer lint
pnpm --filter @oppenheimer/frontend-consumer test
pnpm --filter @oppenheimer/frontend-consumer arch
pnpm --filter @oppenheimer/frontend-consumer build   # tsc -> dist, what the apps consume
```

## Depends on / used by

Depends on `@oppenheimer/frontend-core`, `@oppenheimer/api-client`, `@oppenheimer/shared` and
`inversify`. Used by `apps/web`.
