# Several accounts on one device

Status: **proposed** (2026-12-16). Nothing here is built. This note is the
engineering plan a swarm of agents builds from, once the owner accepts it.

## The ask

The owner works on personal projects and for two organizations, and wants
each kept apart: "each workspace is completely isolated in everything",
"think of it as when you change Gmail account", switched from the account
menu at the foot of the sidebar, and kept in the tab's state rather than
in the URL.

## Decided (proposed)

- **A workspace you can switch to is an account.** Each of the owner's
  three contexts is its own Oppenheimer account (its own sign-in: an
  e-mail, a GitHub or a Google identity), with its own one workspace, as
  every account has today. The console holds several accounts signed in at
  once and switches between them, as Gmail does. One account with several
  workspaces in it was considered and rejected (§2).
- **Nothing crosses between accounts.** Projects, sessions, the plan,
  bots, automations, the inbox, analytics, GitHub (the sign-in token and
  the App installations), model and provider keys, mail, calendar and
  messaging channels, settings, hosts and the agents' logins on a host are
  each one account's. No screen, notification, badge, search or bot sees
  another account's data, and no request can act as an account the tab
  did not pick.
- **The account is the tab's state, not the URL.** A tab works as one
  account, held in the tab (`sessionStorage`), sent on every request it
  makes, and kept across a reload. Switching in one tab never changes
  another tab. A new tab opens as the account last switched to on this
  device. URLs stay as they are.
- **The switcher is the account menu.** Its first row is the tab's account
  (avatar, name, e-mail) with a chevron; it opens the list of accounts
  signed in on this device, the current one ticked, then **Add another
  account** and **Sign out of all accounts**. The menu's Log out signs out
  of the tab's account only.
- **One machine serves several accounts, as several hosts.** A laptop
  paired by three accounts is three hosts, one in each account, run by one
  runner service that holds three identities. Each account's sessions,
  repositories and agent logins live in that account's folders, and its
  agents run with that account's config homes, so a company's Claude or
  Codex subscription never runs a personal session.
- **The one-workspace rule stands.** `auth.md`'s "a personal workspace
  per account" is unchanged: this adds accounts beside each other, not
  workspaces inside one.

## Open questions, with the default this plan takes

1. **Where links from outside a tab land** (a mailed link, a bot's link
   in Telegram or Slack, the Chrome extension). Default: on the device's
   default account; a page whose record that account cannot see says so
   and offers the switcher, and never probes the other accounts.
2. **The account the owner already has, on a host.** Default: it keeps
   the system's agent homes (`~/.claude`, `~/.codex`), so today's logins
   keep working, and every account paired after it gets homes of its own.
3. **The Chrome extension.** Default: one account per install, picked in
   its settings, as today; a mapping from a claude.ai organization to an
   Oppenheimer account is a later slice.
4. **Moving existing work.** Default: projects and sessions made for an
   organization in the personal account stay there. Moving them between
   accounts is not in this plan.
5. **How many accounts on one device.** Default: five, Better Auth's
   `multiSession` default. The owner needs three.

## 1. What exists, and why accounts fit it

- Every row a person makes is keyed by an organization (`organizationId`)
  or a user (`userId`), and each account has exactly one organization. Two
  accounts share no row today, so isolation needs no new column and no
  migration of the API's data.
- **Hosts are already the person's** (`host.ownerUserId`, no organization
  column; `HostResource` scopes own-or-grant). A host paired by account B
  is invisible to account A without a change.
- **GitHub sign-in tokens** (`github_token`, `github_token_pin`,
  `github_user_grant`) are per user, and **installations**
  (`github_installation`) per organization: per account either way.
- **The runner's work folder already has an account level**
  (`apps/runner/internal/sessions/domain/layout.go`, `Tenant{Account,
  Workspace}`), named by the `AccountID` registration answers
  (`apps/runner/internal/pairing/domain/identity.go`). What is missing is
  a runner holding more than one identity.
- **The console reaches the API through one seam**:
  `applyApiClientConfig({ headers: () => authClient.getAuthHeaders() })`
  in `packages/frontend/core/src/modules/core/core.module.ts`. A per-tab
  header is one change there.
- **Better Auth 1.6.25 ships `multiSession`** (not yet enabled): a signed
  `…session_token_multi-<token>` cookie per account signed in on the
  device, `list-device-sessions`, `set-active` and `revoke`, at most
  `maximumSessions` accounts.

## 2. Considered and rejected: one account, several workspaces

The backend is multi-organization at its core (the tenant is the session's
`activeOrganizationId`; create, list and set-active exist). Making the
owner one account in three organizations was planned first and rejected on
the owner's "completely isolated in everything":

- What is per user today would be shared across the three: hosts, the
  GitHub sign-in, API tokens, settings, the agents' logins. Isolating each
  means moving it into the organization: a migration on `host`,
  `host_pairing_token`, the GitHub token tables and their readers, and a
  rewrite of `auth.md`'s "hosts belong to a person" decision.
- The active organization is the session's, shared by every tab, so a
  per-tab workspace would still need the header this plan adds.
- Every client that assumes one organization (`organizations[0]` in
  both `WorkspaceGate`s, the CLI's pinned token) changes in both designs.

Accounts get the isolation from the data model that is already there; the
cost moves to sign-in (a request picks one of several sessions) and to the
runner (one machine, several identities), both bounded.

## 3. Identity: picking one of several sessions per request

### 3.1 The device's accounts

- `multiSession({ maximumSessions: 5 })` joins the server's plugins in
  `apps/api/src/auth/infrastructure/better-auth.config.ts`, and its client
  half joins `sharedClientPlugins()` in `packages/auth/src/client.ts`.
- Better Auth's `/multi-session/*` routes join `disabledPaths` (they would
  hand session tokens to the page): the console reaches the device's
  accounts through a façade in the auth module only:
  - `GET /v1/auth/device-accounts`: for each signed multi-session cookie on
    the request that resolves to a live session, `{ userId, name, email,
    image, workspace: { name, slug }, isDefault }`, never a token.
    `isDefault` marks the main session cookie's account. Ordered by when
    the account was added on this device. The main cookie's account is
    always listed, with or without a multi cookie of its own.
  - **Adopting the session that predates the plugin.** `multiSession`
    writes a multi cookie only for a session created after it is on (its
    after-hook reads `ctx.context.newSession`). The owner's current
    session has none, so a sign-in as a second account would overwrite the
    main cookie and drop the first from the device. `GET device-accounts`
    therefore writes a signed multi cookie for the main session when it is
    missing, and the console calls it before it offers **Add another
    account**. The same repair covers a sign-in past the cap, which the
    hook lets through as main-only.
  - `POST /v1/auth/device-accounts/sign-out`: revokes the session of the
    account the request acts as, deletes its multi cookie, and, when it was
    the main cookie, promotes the next account's session to main. Answers
    the remaining list.
  - `POST /v1/auth/device-accounts/sign-out-all`: Better Auth's sign-out,
    which `multiSession` already extends to every multi cookie.

### 3.2 The account header

- A request names its account with `X-Oppenheimer-Account: <user id>`.
- **One middleware, before Better Auth's handler and before the Nest
  guards**, does the selection. It is an Express `app.use` in
  `apps/api/src/main.ts`, registered before the app initializes, as helmet
  is: Better Auth's handler is mounted with `httpAdapter.use` in
  `AuthModule.configure`, before Nest binds its own middleware, so a Nest
  middleware never sees `/api/auth/*`.
- **Its output is one request-scoped acting account.** When the header is
  present the middleware verifies each multi-session cookie's signature,
  finds the one whose session belongs to that user (at most five session
  reads, served by the Redis session cache), and sets
  `request.actingAccount = { userId, sessionToken }`, frozen, once per
  request, as `RequestTenantResolver` stamps `request.tenant`. That value
  is the model the rest of the plan is written against: the guards, the
  tenant, rate limits, the audit log and the attach-ticket mint read who
  is acting from it (through the session it names), never from the
  cookies.
- **Presenting it to Better Auth is that boundary's detail, kept inside
  it.** Better Auth reads the session from the main cookie and has no
  other input, so the same middleware, and nothing else, presents the
  acting session there: it rewrites the request's `cookie` header so the
  main session cookie carries the acting token (its name from
  `auth.$context.authCookies.sessionToken.name`, so `__Secure-` holds; a
  multi cookie's signed value moves under it unchanged, since the
  signature covers the token, not the cookie's name). No other code knows
  the rewrite exists.
- **Fail closed.** A header naming an account with no signed session on
  this device is refused with a new `AUTH_*` error (401, "That account is
  not signed in on this device"), never served as the main cookie's
  account. A malformed id is a 400. A request with a bearer credential (an
  API token, an OAuth grant, a host assertion) and the header is refused
  when they disagree and ignores it when they match; tokens are one
  account each already.
- **Responses do not move the default, by construction.** For a request
  with an acting account, the same middleware wraps the response's
  header writes (`res.setHeader`, `res.append`, `res.writeHead`) before
  anything downstream runs, so every `Set-Cookie` for the main session
  cookie that any handler emits is moved onto that account's multi cookie
  as it is written. It is not a list of routes to remember: today only
  Better Auth's own responses (a `get-session` rolling refresh,
  `set-active`, a sign-in) and impersonation's forwarded `Set-Cookie` set
  it, and a route added later is covered without knowing about it.
  Without this, working in a tab on account B would make B the account
  every header-less request (a new tab's first call) acts as.
- **No header, no change**: the main cookie is used, as today. The CLI,
  MCP and extension send tokens, not cookies, and are unaffected.
- The header joins the API's CORS allow-list where the console is served
  cross-origin, with a preflight `maxAge` so a custom header does not
  double every call, and the request log's redaction keeps it (a user id, not a
  secret).

### 3.3 Adding an account

- **Add another account** opens `/login` with `?add=1`, and offers
  `/register` beside it: sign-in refuses an identity it does not know
  (`disableImplicitSignUp`), so a new account is made there. Signing in or up
  while signed in creates a new session; Better Auth makes it the main
  cookie and `multiSession` keeps the previous one as a multi cookie.
- GitHub is asked to show its account chooser (`prompt=select_account`;
  Google already sends it), or the browser's signed-in GitHub silently
  signs the same account in again. When the identity that comes back is an
  account already on the device, `multiSession` replaces that account's
  older session with the new one, and the console switches to it and says
  so.
- Back in the console, the tab takes the account that is now `isDefault`
  and stores it as the tab's and the device's last account. A new account
  goes through first run as any sign-up does (`auth.md`, onboarding).
- At five accounts **Add another account** is disabled, its reason shown:
  "Sign out of an account to add another (5 at most on one device)."
- Account linking: a provider identity whose verified e-mail matches
  another account's links into it under the current linking rules. The
  add flow states which account the identity landed in, so a
  surprise link is seen at once.

### 3.4 What stays per account

Everything, including the API tokens a person mints, OAuth consents,
`user_settings` (theme, language, attended-time threshold), session mutes
and inbox marks. Theme and language are applied from the tab's account on
switch.

## 4. The console

### 4.1 The tab's account

- A new `activeAccount` module in `packages/frontend/core` holds the
  tab's account: `sessionStorage` for the tab, `localStorage` for the
  device's last account, the device list from
  `GET /v1/auth/device-accounts`.
- `authClient.getAuthHeaders()` adds `X-Oppenheimer-Account` from it, so
  every generated-client call, and the Better Auth client's own calls
  (linking, change password, device sessions), carry it. **Log out moves
  off `authClient.signOut()`** (`core/modules/auth/auth.repository.ts`):
  `multiSession` extends Better Auth's sign-out to every account on the
  device, so Log out calls the façade's sign-out of one account, and only
  **Sign out of all accounts** calls Better Auth's. Any
  `fetch` outside the generated client is found (`rg "fetch\("` over the
  frontend packages) and moved onto it or given the header.
- Boot: the tab's stored account if it is still on the device; else the
  device's last; else the default. A stored account that is gone (signed
  out in another tab) falls to the default and the tab says which account
  it is now.
- **The live streams**: a browser `EventSource` cannot send headers, so
  every stream takes the account as a query parameter (`?account=<user
  id>`, an API address, not the page's), added once in `ServerEventStream`
  (`frontend/core`), which opens both the workspace stream and the bots'
  stream. The middleware reads the parameter on `GET` stream routes only,
  under the same fail-closed rule as the header.
- **The relay**: the attach ticket is minted over HTTP with the header, so
  it is the tab's account's. The socket itself needs no change.

### 4.2 Switching

- Switching cancels every query in flight, clears the cache
  (`queryClient.clear()`, not `invalidateQueries`: a refetch would draw
  the old account's data until it answers), closes the live stream and
  every relay socket, sets the tab's account, and navigates to
  `/sessions`. Answers that land after the switch are dropped: each
  query's key carries the account it was asked as
  (`client-state.md`, late answers).
- Unsaved input (a composer draft, an open form) asks before the switch;
  drafts kept on the device are keyed by account so one never surfaces
  in another.
- **Device-local state is scoped by the store, not by its callers.** The
  `activeAccount` module provides the storage service
  (`IStorageService`, bound in `core.module.ts`) as an account-scoped
  store: it prefixes every key with the tab's account, and its callers
  keep the keys they use today. Drafts, "Mark as unread", last-used tabs
  and collapsed sections are scoped without a change of their own. A
  one-time sweep moves the code that reaches `localStorage` or
  `sessionStorage` directly onto the store, and a lint rule in the
  frontend packages then refuses direct use outside the store and
  `activeAccount` itself (which keeps the device's last account,
  unscoped), so the next caller cannot forget.
- **The persisted query cache** is one `localStorage` key for every tab
  (`oppenheimer.query-cache`, `apps/web/src/providers/query-provider.tsx`),
  which `queryClient.clear()` does not reach and which two tabs on two
  accounts would overwrite in turn. Its persister is given the
  account-scoped store, so its key gains the account like every other
  (`<user id>:oppenheimer.query-cache`), and `reconcileCacheOwner`
  (`core/react/persistence.ts`) checks the tab's account, not the
  device's last sign-in.
- **Device mutes**: `useAdoptDeviceMutes` adopts legacy mutes once per page
  load; it runs once per account instead, or account B's 404 drops A's.
- **Analytics**: PostHog's persistence is shared by the tabs of a device.
  Switching calls `reset()` and then `identify()` as the new account, and
  analytics keep their persistence in memory, so one tab's identity never
  labels another tab's events.
- A `BroadcastChannel` tells other tabs when an account is signed out on
  the device; a tab on it falls to the default account and says so.

### 4.3 The menu

- The account menu (`packages/frontend/web/src/shell/components/user-menu.tsx`)
  opens on the tab's account: avatar, name and e-mail, with a chevron
  opening the device's accounts (avatar, name, workspace name, the
  current one ticked), **Add another account**, and **Sign out of all
  accounts**. Theme, language and the user-menu links stay below it, Log
  out at the foot, signing out of the tab's account only.
- The sidebar's foot row shows the tab's account, so the account is
  always on screen. With one account on the device the menu draws no list,
  only **Add another account**.
- A keyboard path: the list's rows are menu items; switching needs no
  pointer.
- Light and dark screenshots of the menu with one and with three accounts.

### 4.4 Notifications

A tab notifies only about its own account. Browser notifications, the
title's count and the favicon dot read the tab's account. A device with
two tabs on two accounts gets each account's notifications from its own
tab, as Gmail does. No badge for another account on the switcher.

## 5. Mobile

- The app holds one session cookie per account in the secure store
  (`apps/mobile/lib/auth-client.ts`, `sessionCookieHeaders()`), and one
  active account for the whole app, as Gmail's app does.
- The switcher is the drawer's avatar: the same list, Add another account,
  Sign out.
- Switching clears the query cache and the live stream as on web.
- The Expo plugin keeps every cookie in one SecureStore value, which
  five accounts' cookies may push past its size warning (about 2 KB). The
  app keeps one value per account instead, and sends the active one.
- Built and bundle-checked here; native rendering is not seen on a phone
  in a cloud session (answers.md, 2026-11-26).

## 6. CLI, MCP and the extension

- **CLI**: profiles. `opp login --profile <name>` stores a token per
  profile (`~/.config/oppenheimer/profiles/<name>.json`); `opp --profile
  <name> …` and `OPP_PROFILE` pick one; `opp profiles` lists them, `opp
  login` without a profile writes `default`. Each profile's token is its
  account's, pinned to that account's workspace as today.
- **MCP**: one server per account, each configured with its own
  `OPPENHEIMER_API_TOKEN`; the docs show two entries side by side. No code
  change beyond the docs.
- **Extension**: one account per install, chosen in its settings (open
  question 3).

## 7. The runner: one machine, several accounts

### 7.1 Identities

- The runner's state holds one identity per account:
  `identities/<accountId>/config.json` and its 0600 key, where today there
  is one `config.json`. An update migrates the one identity into
  `identities/<accountId>/` on first start (the layout version moves, and
  an older runner refuses the new layout rather than reading half of it).
- `runner pair <token>` on a paired machine **adds** an identity; it
  replaces one only for the same account (`--force`, re-pairing a host
  that was removed). `runner identities` lists them; `runner unpair
  <account>` removes one and its folders, after a confirmation that names
  what is deleted.
- **One link per identity.** The service dials one socket per identity,
  each with its own boot assertion and key, reconnecting independently.
  A host removed in account B closes B's link and leaves A's.
- **What goes out on a link is that account's only.** Today every link
  write reads the whole runner: `linkHandler.snapshots()`
  (`apps/runner/internal/daemon/link_hello.go`) puts every live session in hello
  and heartbeat, and the control plane refuses a whole hello that names a
  session it does not know, so a second identity would break both links.
  The fix is one view, owned by the identity, not a filter per writer:
  each identity holds an `AccountSessions` view over the sessions
  service that yields only the sessions whose recorded account is its
  own (a session records its account when it is created). Every writer
  on that identity's link takes the view in place of the whole service:
  snapshots, the event reporter (`internal/link/reporter.go`), the
  credential broker (`internal/daemon/credentials_broker.go`), the cloud
  ledger and the child-session path (`runner sessions run` over the local
  socket, `sessions/app/children.go`). A writer never sees another
  account's sessions, so it has no filter to forget; a new writer gets
  the view by construction, since the link's dependencies offer nothing
  else. The view asserts loudly (a test failure, a refused send in
  production) if a session of another account ever reaches it.
- **The local socket** (the credential helper, `runner sessions`, MCP,
  local attach) keys each request by the account of the session that
  calls it. A session the host's own CLI creates names its account
  (`--account`, defaulting to the first identity); with one identity
  nothing changes.
- The install script and the console's Add host dialog: on a machine where
  the runner is installed, the command adds an identity instead of
  installing a second service.

### 7.2 What is host-level and what is the account's

Each `apps/runner/internal/*` module is classified, and an account-level
one is keyed by identity:

| Module | Today | Becomes |
| --- | --- | --- |
| `link`, `pairing`, and the link handlers in `cli` (`link_*.go`) | one | per identity |
| `scopes`, `apikeys` (the local HTTP server's key catalog) | one | host-level; a key's grants name the account they act in |
| `sessions` (and its layout) | tenant in the path | per identity, already split on disk |
| `telegram`, `whatsapp` | one | per identity (they are an account's channels) |
| `ports` (previews) | one | shared allocator, each port owned by one identity's session; a preview is reachable only through its account's link |
| `updates`, `service`, `arch`, `config` | one | host-level, one for the machine |
| `host` (inventory, presence, networks) | one | gathered once, reported on every link |
| `cli`'s local socket and single-instance lock | one | one socket and lock for the machine; each request keyed by its calling session's account |
| `desktop`, `devices`, `direct`, `server` | one | audited: a switch a bot can turn (screen, browser, exec) is the account's that turned it |

The audit is the first commit of the runner layer, a table like this one
filled in from the code, each row with its reason.

### 7.3 Agent logins and git identity per account

- Each account has agent homes under its folder (`<account>/agents/claude`,
  `<account>/agents/codex`, and the same for each agent in the catalog with
  a config-dir variable), set on its sessions' environment:
  `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, and the rest from each agent's
  catalog entry. The readers that already honour them (`transcript`,
  `agenttrust`, `cloud/codex.go`) read the session's, not the process's.
- The account the machine was first paired with keeps the system homes
  (open question 2).
- Logging an agent in for an account is the console's existing login
  flow, run with that account's homes.
- **macOS Keychain**: Claude Code keeps its credential in the login
  Keychain on a Mac. A spike (Wave 0) confirms whether a set
  `CLAUDE_CONFIG_DIR` gives it a Keychain item of its own; if it does
  not, accounts after the first use the CLI's file credential on macOS,
  and the note records it.
- Git identity: a session's `GIT_AUTHOR_*` and `GIT_COMMITTER_*` come from
  its account's profile; pushes already use installation tokens minted
  per session.

## 8. Security

- A request can act only as an account whose signed session cookie the
  browser already holds: the header selects, it never authenticates. A
  forged or stale header is refused, not downgraded.
- Session tokens stay in httpOnly cookies; no endpoint returns one to the
  page (the raw `multi-session` routes are closed).
- CSRF: unchanged. The header is not a credential, and cookies keep their
  `SameSite` attributes.
- Cache: a tab's cache is cleared on switch, and query keys carry the
  account, so a late answer can never render under another account.
- Runner: one identity's link cannot drive another identity's sessions;
  each command carries no account, the link it arrived on is the account.
  A test sends B's session id down A's link and expects a refusal.
- Runner, on the machine itself: accounts paired on one machine trust each
  other there (decided 2026-12-17). One person owns every account a
  machine serves, and the runner runs every account's sessions as that
  machine's one OS user, so an agent in one account's session can read
  another account's identity, checkouts and agent homes, and reach its
  tmux sessions, as it can already read the user's `~/.ssh`. File modes
  do not stop a process of the same user. What this plan isolates is
  everything that crosses the control plane: a link, a console, a token
  or a report acts for one account only. On the machine, per-account
  folders and homes keep accounts apart by layout, not by permission. An
  OS user (or sandbox) per account is left for later, if a machine ever
  serves accounts that are not one person's.
- Rate limits and audit logs key by the acting user, which the middleware
  has already selected.

## 9. Edge cases

| Case | Behaviour |
| --- | --- |
| The tab's account is signed out in another tab | Falls to the default account, says which |
| All accounts signed out elsewhere | The tab goes to `/login` |
| A session expires for one account | That account shows "Sign in again" in the switcher; others unaffected |
| The sixth account | Add another account is disabled, with its reason |
| The same identity added twice | Switches to the account already on the device and says so |
| A deep link to a record of another account | Not found in this account, with the switcher; no cross-account probe |
| Two tabs on two accounts open the same host | They see two different hosts (one per account), each its own |
| A bot or automation running in account A | Unaffected by switching; it runs server-side as A |
| A session pane open during a switch | Its relay socket closes before the cache clears; nothing of A is drawn under B |
| An answer arriving after a switch | Dropped (its key names A) |
| Pairing a machine already paired by the same account | Refused unless `--force`, which re-pairs that one identity |
| An older runner after the identity migration | Refuses the newer layout, never reads it partly |

## 10. Rollout

- **Multiple accounts are available to everyone from the first release.**
  There is no feature flag or account allow-list. Every signed-in user
  can add another account from the menu.
- Deploy account selection on every API instance before releasing clients
  that send an account header or stream parameter. Keep that support in
  place during a client rollback. The API must honour an explicit account
  selection or reject the request, never silently use the default.
- No API data migration. The runner migrates its own state on update.

## 11. Tests

Each test names the behaviour it protects and the regression that breaks
it.

- **API, integration**: two accounts on one cookie jar; the header picks
  each; a header naming an absent account is 401 and not the default; a
  rolling refresh under the header leaves the main cookie alone; a session
  created before the plugin was on is adopted, and still listed after a
  second account signs in; the device-accounts list carries no token;
  sign-out of one leaves the other; a stream opened with `?account=` acts
  as that account;
  every `/multi-session/*` path answers 404.
- **Console, unit**: the header is on every request; the storage service
  scopes a key by the tab's account and a direct `localStorage` use fails
  the lint; a switch clears the
  cache and drops a late answer; device-local keys and the persisted
  cache carry the account; Log out leaves the device's other accounts.
- **Runner, Go**: an identity's `AccountSessions` view yields none of the
  other identity's sessions and asserts on one; two identities dial two links; A's hello and heartbeat
  carry none of B's sessions; a command for B's session on A's link is
  refused; a child session started over the local socket reports on its
  parent's link; the migration moves one identity and
  is idempotent; each session's environment has its account's homes.
- **E2E** (`e2e/`): in one browser, an ordinary user signed in as A
  adds B from the menu without any rollout configuration; two tabs, one on each;
  a session made in each; switching in one tab leaves the other; neither
  account's lists ever show the other's rows; one runner paired by both
  shows one host in each account.

## 12. Work breakdown

Stacked pull requests (`steward`, "Stacked pull requests"), each through
the order, green on its own head, `propose`-labelled. Wave 0 is serial;
the layers of Wave 1 are independent of each other and run as parallel
agents, each based on Wave 0's top; Wave 2 follows them all.

### Wave 0: foundations (one agent, serial)

| # | Pull request | Done when |
| --- | --- | --- |
| 0.1 | **Spikes**: Claude Code's macOS Keychain item under `CLAUDE_CONFIG_DIR`; `multiSession` with the Redis `secondaryStorage` and the `session.create.before` hook; `prompt=select_account` on GitHub and Google | A research note in `product/research/` with each answer and its evidence |
| 0.2 | **API: the device's accounts**. `multiSession`, the closed paths, the selection middleware, the response cookie rewrite, the `device-accounts` façade, the new error code (and its row in `apps/docs/docs/errors.md`), Swagger, `pnpm generate:api-client` | §11's API tests green |

### Wave 1: in parallel (six agents)

| # | Agent | Scope | Done when |
| --- | --- | --- | --- |
| A | Console: the tab's account | `activeAccount` in `frontend/core`, the header seam, the streams' query parameter, the switch (cache, sockets, drafts, storage keys, the persisted cache, device mutes, analytics), Log out through the façade, `BroadcastChannel` | Console unit tests; a switch on the local stack shows no row of the other account |
| B | Console: the menu | The switcher in `user-menu.tsx`, Add another account and the `?add=1` sign-in, the sidebar row, the disabled sixth, copy in `packages/translations` | `interface-design` review; light and dark screenshots with one and three accounts |
| C | Runner: identities | §7.1–7.2: the identity store and migration, one link per identity, outbound filtering by account, the local socket's keying, `pair` adds, `identities`, `unpair`, the module audit and its keying | §11's runner tests; one machine paired by two accounts on the local stack |
| D | Runner: agent homes | §7.3: per-account homes, the session environment, the readers, git identity, the Keychain outcome of 0.1 | A Claude Code and a Codex session in two accounts on one host, each with its own login |
| E | Mobile | §5 | `tsc`, tests and `expo export` green; stated plainly as unseen on a phone |
| F | CLI and docs | §6: CLI profiles, the MCP and extension docs, the user guide page on adding an account (`pnpm generate:guide`) | `opp --profile` against two accounts on the local stack |

### Wave 2: end to end (one fresh agent)

| # | Pull request | Done when |
| --- | --- | --- |
| 2.1 | The e2e suite of §11 and the verification of every Wave 1 layer on the local stack, by an agent that wrote none of them | `PASS` with evidence on each layer's pull request |

### Dependencies

```
0.1 ─► 0.2 ─┬─► A ─► B
            ├─► C ─► D
            ├─► E
            └─► F
A, B, C, D, E, F ─► 2.1
```

B depends on A (the menu switches through A's module); D on C (the
homes hang off an identity). The others are independent.

## 13. Risks

- **The runner's outbound path** reads the whole process in several places
  today (§7.1). Mitigation: the per-identity `AccountSessions` view is
  the only session source a link's writers are given, so isolation is
  owned once; its assertion makes a wrong view fail loudly in tests
  instead of leaking.
- **The cookie rewrite is the sharpest edge.** A response that set the
  main cookie unseen would move the default account under the owner's
  feet. Mitigation: the response side wraps the header writes of every
  response under an acting account (§3.2), so no route can bypass it, and
  the integration test drives a rolling refresh, a re-issued session, a
  sign-in and an unrelated route under the header.
- **Better Auth upgrades** may change `multiSession`'s cookie names. The
  middleware reads them through the plugin's own helpers where exported,
  and the integration test fails loudly on a rename.
- **The runner's migration** runs on the one machine the owner uses
  (answers.md, 2026-11-20: hosts are moved by hand). It is idempotent,
  keeps the old `config.json` until the new layout has served one link,
  and `runner status` says which layout it is on.
- **Keychain on macOS** may force file credentials for every account
  after the first; 0.1 decides it before D starts.
