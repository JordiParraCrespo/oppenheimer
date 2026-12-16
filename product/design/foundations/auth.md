# Auth in the MVP

One page on who can do what, so nobody has to read the starter's
authorization kernel design (`AUTHORIZATION.md` in the repo root, kept as
history) to work on the MVP.

## Decided

- **Identity** is Better Auth from the starter: GitHub, Google, and
  email plus password, account linking, cookie sessions. Sign-in and
  Connect GitHub are two different things (scope.md, `../../archive/github-app-install.md`).
- **A personal workspace per account.** Sign-up creates one
  `organization` row with the account as its single `owner` member and
  the org-scoped `owner` application role that opens it
  (`apps/api/src/organizations/commands/provision-personal-workspace/`). One user per workspace.
  Onboarding step 2 **names** that workspace and gives it its permanent
  address (the slug under `oppenheimer.dev/`, checked for availability
  as you type); the name can change later, the address cannot
  (`../console/screens.md` §onboarding, decided 2026-09-19).
  No roster UI, no invitations, no teams in the MVP; the routes the
  starter ships for them stay unexposed in the console and come back
  with the teams slice on the same tables.
  The server holds the same line (2026-11-27): Better Auth's own
  organization writes (`/api/auth/organization/*`: the roster,
  invitations, teams, and organization create, update and delete) answer
  404 to clients, so a membership only changes through the façade,
  which writes the application role with it
  (`auth/infrastructure/closed-auth-paths.util.ts`). Its invitation
  routes stay for the teams slice, hardened: accepting needs a verified
  email, accepting again grants the member's current role rather than
  the invitation's, and a membership that ends revokes the API tokens
  its person pinned to the workspace.
- **Several accounts on one device** (proposed 2026-12-16,
  [`accounts.md`](accounts.md)): a person who works in several isolated
  contexts holds one account for each, signed in side by side, and each
  tab acts as one of them. Each account keeps its one workspace; this
  rule is unchanged.
- **Sign-up opens the first-run flow, not the console.** Registering —
  by email or through a provider — lands on `/onboarding/workspace`,
  because the hook can provision a workspace but cannot name it. The
  gate off that step is whether the **address has been claimed**, not
  whether a workspace exists: every account has one from the moment it
  signs up, so presence would send everybody straight past the step
  they were sent to. A workspace whose slug is still the provisional
  one the hook minted (the account's name plus eight hex characters)
  has not been named; one whose slug a person chose is finished, and
  `/onboarding/workspace` returns it to `/sessions`. Signing *in* never
  enters the flow. (Decided 2026-09-21; the flow previously ended at
  sign-up and the four steps were unreachable.)
- **The flow is walked once, and Ready is what says so.** The claimed
  address finishes the *account*, and two steps still run after it, so
  it cannot also be the test for the rest of the flow — every
  legitimate arrival at the landing is finished too. What the landing
  asks is whether this navigation is the walk: step 2's claim opens
  one, the flow's own links carry it, and `/onboarding/ready` reached
  any other way — Back out of the console, a typed address, a second
  tab — returns the reader to `/sessions` instead of congratulating
  them again. Add host asks the same question, for the same reason: the
  console pairs a machine in its own dialog now, so nothing links at
  step 4 and it is first-run's alone. Connect GitHub is the one step
  that is not gated and is not meant to be — New session's repository
  chip still sends a finished account there to install the App, and
  version 1 draws no other screen that does (`../console/screens.md`). A reader the console
  sent there is not walking, so continuing lands them back in the
  console rather than in the rest of the flow. (Decided 2026-09-22;
  before it, only step 2 was gated and the landing could be re-opened by
  pressing Back.)
- **The console creates exactly one organization: your own.** Sign-up's
  hook is best-effort, so `/onboarding` is the recovery path for an
  account that ended up with no workspace — it creates one and makes the
  caller its owner. It is not organization management: there is no
  roster, no invitation, no second workspace, and an account that
  already has one is sent back to `/sessions`. An account with none
  cannot reach the product shell at all, so creating it is the only way
  forward from that screen besides signing out.
- **Provisioning is gated on membership, not on ownership.** An account
  that already belongs to *any* organization is left alone. With no
  invitations in the MVP that is the same rule as "already has a
  personal workspace"; the two come apart the day an invitation can
  place an account somewhere before it owns anything, and the teams
  slice decides then whether an invitee also gets one of their own.
- **Hosts belong to a person; workspaces borrow them.** A host row
  carries `ownerUserId` and no workspace id, the way Better Auth hangs
  `session` and `account` off `user`: a laptop is a device of the
  person's. `HostResource` declares only `'own'` and `'grant'`, so the
  kernel scopes hosts own-or-grant with no tenant block
  (`applyAccessScope` skips it when the resource has no organization
  key), and sharing one with a teammate is an `access_grant` it already
  supports. The reasons are physical: a session on a direct-mode host has
  full access to that machine (F10), runs under its owner's Unix account,
  and spends the agent login that is "the host's own"
  (scope.md) — that person's subscription, which is why host and login
  sit on one axis. A person with a personal and a company workspace pairs
  one laptop once, and either workspace runs sessions on it; the on-disk
  layout keeps the two apart under a per-workspace directory. The pairing
  token is minted by a signed-in user, and the host it creates is theirs;
  the runner's public key is a column on the host row rather than a table
  of its own, and the retired key joins it as a second column when
  rotation arrives on the link (`../runner/runner-install-and-update.md` §3) — rotation needs exactly two keys,
  never N, and every runner boot reads them.
- **Sessions belong to a workspace, and run on a host their creator may
  use.** `POST /sessions` loads the host through the own-or-grant scope
  and refuses otherwise. Attaching to a session needs a session in the
  caller's workspace plus a short-lived attach ticket minted by the
  control plane (protocol.md). The relay checks the ticket, never the
  browser cookie, on the socket. The one way in from outside the
  workspace is a share link (`../sessions/session-share-links.md`), whose ticket is judged as its
  creator's, so it opens nothing they could not. Since 2026-10-13 that
  way in is a session's one share (`../sessions/session-share-links.md`): named people or anyone signed in,
  judged as the member who shared it, and never signed out.
- **GitHub access is per session.** The control plane mints a one-hour
  installation token narrowed to the session's repository and hands it
  to the runner over the relay; nothing lands on disk (scope.md).
- **Scopes and API tokens** from the starter stay in the API: they are
  what the CLI and MCP server will use in their slice. A new endpoint
  still declares `@RequireScopes`, as `AGENTS.md` says.
- **A credential kind is a contribution, not something the auth layer
  knows.** `apps/api/src/auth` is a kernel: it recognises the two
  credentials it issues itself — a Better Auth session and an OAuth
  grant — and knows nothing else about who authenticates. Every other
  kind is registered by the module that owns it, which spreads
  `AuthModule.contributeCredentials([<Kind>CredentialResolver])` into its
  own providers: API tokens
  contribute theirs from `apps/api/src/api-tokens`, and a host's boot
  assertion is the `host` kind the hosts module contributes from
  `apps/api/src/hosts`. The kernel asks each
  registered resolver whether a presented credential is its own and
  takes the first that claims it; a resolver that claims one and then
  refuses it is the answer, so a stale credential never falls back to a
  session. What a credential authorizes (`ScopeContext`) and what the
  guards do with it are unchanged.
- **The organization a route names is the organization authorization
  runs in.** A route scoped to an organization — in its path, or in the
  query or body where a route takes one — is authorized in the
  organization it names; any other route is authorized in the session's
  organization. A malformed organization id is refused (`AUTHZ_003`),
  never replaced by the session's. A caller who is not a member of that
  organization holds no roles there and is refused by the policy check
  (`AUTH_002`); a route's "not a member" error (`ORG_003`) is only for a
  caller whose global roles pass that check but who has no membership
  there. There is no header to act in another organization; it stays out
  until a client needs it. (Decided 2026-09-27.)
- **Sessions are cached in Redis, and a cached session never outlives its
  revocation.** Better Auth keeps each session in Redis in front of the
  `session` table (`secondaryStorage`), so a signed-in request costs one
  Redis read instead of a session-and-user query; the table stays the
  record, written on sign-in and read whenever Redis misses or is down.
  Keys are SHA-256 digests (`ba:<hex>`), never the token. Deleting a
  session row deletes its cached copy first and fails if Redis cannot be
  reached, and every write the API makes to a user or session row outside
  Better Auth — a deactivation, a profile edit, a removed member, the
  provisioned workspace, a deleted account — updates or drops the copy in
  the same request. The signed cookie cache (`session.cookieCache`) was
  considered and rejected: nothing server-side can revoke it, so a ban, a
  deletion or "sign out other devices" would wait out its lifetime.
  Sessions signed in before the cache existed keep answering from
  Postgres until they are refreshed or expire. (Decided 2026-09-28.)
  Anything that lists a user's sessions reads the table, not the cache:
  Better Auth's own list walks its Redis index, which never saw those
  sessions, so the admin list (and revoking one by id) reads the rows. A
  delete of more rows than Better Auth hands its hook (100) evicts the
  copy of every row the user holds. (Added 2026-09-28.)
- **Credential writes are session-only.** Changing the password or the
  email, signing devices out and deleting the account carry no scope, so
  no API token or OAuth client reaches them: a leaked token that could do
  any of them is the account. A new email is used only once a link sent
  to it is followed (`api-modules-and-data-model.md` lists the routes).
- **Roles.** The platform roles (`user`, `admin`, `superadmin`) and the
  org-scoped `owner` role are the only ones the MVP needs. The role
  editor and the admin console are carried for later, not part of the
  console.

## Open questions

1. Attach ticket lifetime and whether it is single-use (protocol.md).

Question 2 — whether a host pairing token is bound to the user who minted
it or only to the workspace — is **decided above**: the token is bound to
the user, and so is the host it creates. A token carries
`ownerUserId`, the row it redeems into carries the same column, and
neither carries a workspace.
