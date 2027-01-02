# Decisions that changed

Every decision that replaced an earlier one, so nobody is misled by an
older note. When a decision changes, add a dated line here and keep
[`brief.html`](brief.html) in sync; `scripts/checks/repo/product-sync.mjs` fails a
branch whose roadmap or archive moved without both. An edit that changes no decision says so in a commit trailer,
`Product-Sync: <why>`. Lines are never rewritten: a later decision gets a
line of its own.

Lines cite the design notes as `design/…`. Those notes were removed on
2026-12-28; read them in git history at `5c71d9427`, under `product/design/`, or at `da41f1854`
for a section written on their last day.

There are three logs, kept as they were written. A new line goes in the
one its decision belongs to:

- [Across the product](#across-the-product): what one part of the notes
  changed about another (the planning notes, the design, the stack).
- [The design](#the-design): decisions about how the product works, started as the
  MVP decision log; "the MVP decision log" in older lines means this one.
- [The roadmap](#the-roadmap): what comes next and in what order.

## Across the product

- `archive/vision-and-plan.md` proposed the Claude Agent SDK as the core. `archive/terminal-first.md` replaced it
  with a raw terminal; the SDK is a later add-on for unattended runs.
- `archive/vision-and-plan.md` proposed a Node runner. `archive/machines-and-vm-provisioning.md` changed it to a single static
  Go binary.
- `archive/multi-account.md` first flagged the macOS Keychain as a blocker for multiple
  Claude accounts; it then verified that Claude Code 2.1.144+ scopes the
  Keychain entry per config dir, so it is not.
- `archive/mvp.md` was first written as a five-screen MVP, then cut to sessions
  only on direct machines, then, after seeing the console mockups,
  reset to sessions in VMs with repo, branch, and agent chosen at
  creation. The session view stays a terminal; the Agent SDK stays out.
- `archive/security-review.md` first proposed one persistent home volume per target. After a
  review found that conflicted with running two accounts concurrently,
  `archive/security-review.md`, `archive/multi-account.md`, and `archive/mvp.md` now use one volume per account.
- `archive/mvp.md` records the VM lifetime decision: pause while idle, resume on
  visit, destroy on close. The phase table in `archive/vision-and-plan.md` is superseded by
  the order of work in `archive/mvp.md`.
- `archive/mvp.md` chose Firecracker first. `archive/reuse-gha-runner.md` replaced it with libvirt/KVM
  because an existing, hardened controller already runs that on the
  target host. Firecracker is now a later cold-start optimization.
- `archive/targets-and-github-auth.md` and `archive/github-experience.md` described Claude Code on the web's access model, where
  the user's OAuth grant reaches any repository the account can see and
  the App only adds webhooks. `archive/github-app-install.md` chooses the stricter model: the
  App installation, with all or selected repositories, is the access
  control.
- `archive/mvp.md`'s single "pause when idle" became `archive/sleep-wake-and-pricing.md`'s three tiers,
  tuned to the real host (i7-6700, 64 GB, SATA SSD): pause in RAM after
  ten minutes, suspend to disk after two hours, hibernate after a day.
- `archive/mvp.md` said a VM per session. `archive/workspace-layout.md` keeps that for Ephemeral
  sessions and makes Keep sessions worktrees inside one workspace VM per
  repo per host, so the worktree UX matches Orca and ten sessions on a
  repo share one clone, one setup, and one Docker daemon.
- `archive/vision-and-plan.md` proposed Next.js for the web app. `archive/mvp.md` §11 leaves the
  framework open with a recommendation for a Vite + React SPA; Next.js
  used as a client app is also fine. The firm point is only that the
  console is a real-time client, not a server-rendered site.
- `archive/mvp.md`'s VM-based MVP is superseded by `design/foundations/scope.md`: the MVP
  is Orca on the web without VMs, sessions directly on your own hosts,
  Claude Code first. The VM design is the slice after, not deleted.
- Sign-in was GitHub-only; it is now GitHub, Google, and email plus
  password on day one, with Connect GitHub as a separate step
  (`design/foundations/scope.md`).
- `archive/vision-and-plan.md` and `archive/mvp.md` and `design/foundations/control-plane.md` said Hono plus
  Drizzle for the control plane. The code started from the Flama
  starter, so the control plane is NestJS plus TypeORM on Postgres, with
  Better Auth for identity. The modules and the data model are unchanged;
  only the framework is (`design/foundations/control-plane.md`).
- The codebase keeps every app the starter ships (admin, mobile, CLI,
  MCP, showcases, Helm) from day one, so later slices need no porting.
  Only `api`, `web`, `runner`, `docs` and `e2e` are the MVP; the rest is
  carried, not built on, until its slice arrives (`AGENTS.md`).
- The personal workspace is a row in the starter's `organization` table
  with the account as its single owner member, created at sign-up. No
  roster, no invitations, no teams are exposed in the MVP
  (`design/foundations/auth.md`).
- Signed self-update moved from `design/foundations/scope.md`'s out-list
  into the MVP. What changed is *when*, not what: F26 always said signed
  updates the control plane cannot forge. Design in
  `design/runner/runner-install-and-update.md`; F26 is now on the `design/foundations/security-checklist.md`
  checklist.
- `archive/machines-and-vm-provisioning.md` cited herdr from its website. `research/lessons-from-herdr.md` reads its source: the
  architecture matches ours, but herdr owns the PTYs, so its agents do not
  survive a restart. Our tmux layer is what buys that, at the cost of
  terminal fidelity — recorded as a trade, not a win.
- `design/foundations/scope.md` and `design/console/screens.md` said onboarding was four
  screens ending on New session and a session was one repository. The
  version-1 frames, walked with the owner on 2026-09-19, changed both:
  onboarding names the workspace and lands on a Ready summary, and a
  session may span several repositories, one worktree each. Recorded in
  `design/foundations/scope.md`, `design/console/screens.md`, `design/foundations/auth.md` and the MVP decision log.
- `design/foundations/scope.md` and `design/console/screens.md` said, from 2026-09-19, that a
  session may span several repositories. The runner makes one worktree per
  session, and a two-repository session was accepted, refused by the host and
  left spinning (#56); on 2026-09-23 the owner set the MVP to one repository
  per session. The model keeps checkouts as a list with a primary, so several
  repositories returns with the runner slice that makes several worktrees.
  Recorded in `design/foundations/scope.md`, `design/console/screens.md`, `design/foundations/api-modules-and-data-model.md` and the MVP decision log.
- `design/foundations/api-modules-and-data-model.md` said a session has zero or
  more checkouts, zero being a session with no git. The runner makes a
  session from exactly one repository, so a session with none was recorded,
  then failed on the host. On 2026-09-27 the owner set the create body to
  exactly one checkout, and the console's composer stays disabled until a
  repository is picked. Recorded in `design/foundations/scope.md`, `design/foundations/api-modules-and-data-model.md` and the MVP decision log.
- `design/foundations/auth.md` said first-run's gate is the claimed address
  off step 2. That still ends step 2, and it cannot end the flow: two
  steps run after the claim, so every legitimate arrival at the Ready
  landing is finished too. The landing asks instead whether the
  navigation *is* the walk, and `/onboarding/ready` reached any other way
  — Back out of the console, a typed address — returns the reader to the
  console, and Add host asks the same, now that the console pairs a
  machine in its own dialog rather than sending readers into step 4.
  Connect GitHub is not gated, because New session's repository chip
  still sends a finished account there to install the App
  (`design/console/screens.md`).
- `archive/targets-and-github-auth.md`'s open question about screen manifests is answered by `research/lessons-from-herdr.md`:
  lifecycle hooks are authoritative where an agent has them, screen reading
  is the fallback, and rules carry a priority and negative guards rather than
  being a chain of ifs (`design/runner/runner.md` §9).
- The control-plane modules and data model *have* now changed, where the
  line above said only the framework had. `design/foundations/api-modules-and-data-model.md`
  replaces `archive/machines-and-vm-provisioning.md`'s seven modules and its first-cut table list with
  five modules — `hosts`, `github`, `projects`, `sessions`, `relay` —
  and eight tables, held to the shape of the starter's own Better Auth
  schema —
  flat rows, credentials inline with their subject, a table only where
  the lifetime is independent. `installations` and `repositories` merge
  into one aggregate;
  `tokens` becomes a port rather than a module because an installation
  token is never stored; `events` is a table inside `sessions`; `jobs`
  disappears because the outbox already is one. Models and coding agents
  get no table at all, and "GitHub allowed repositories" turns out to be
  the same noun as "repositories" — the App installation is a boundary
  GitHub already enforces.
- `archive/workspace-layout.md` said one worktree per session under
  `workspaces/<repo>/main`. `design/foundations/api-modules-and-data-model.md`
  supersedes its §1: a session may check out **several** repositories,
  those checkouts live under the session rather than under the repo, and
  one bare store per repository serves the workspace. The store is a
  bare clone, always owner-prefixed, and every directory name is a
  database constraint instead of a convention. A **project** level above
  the repository was in `design/foundations/api-modules-and-data-model.md`'s first draft and was taken out on
  2026-09-26, when a project became a saved scope a person creates and
  metadata only, so a session can move between projects without anything
  on disk moving. `archive/workspace-layout.md` §2 onward still stands.
- `design/foundations/auth.md` said hosts belong to the workspace that
  paired them, then to a workspace and an owner. `design/foundations/api-modules-and-data-model.md` now
  makes a host the person's, borrowed by every workspace they are in,
  the way Better Auth hangs devices and logins off `user`; the on-disk
  layout gains a `workspaces/<org>/` level. `archive/multi-account.md`'s
  per-account config directories remain the answer to several logins on
  one machine, and remain a later slice.
- `design/foundations/api-modules-and-data-model.md` first mirrored every installation's repository set
  with webhooks and a resync. It now lists repositories live from GitHub
  and keeps a row only for repositories a session has checked out.
  `archive/github-app-install.md`'s "the installation is the access control" is unchanged; what
  changed is that we stopped keeping a copy of the list it controls.
- The same note then dropped the repository table entirely: a checkout
  carries GitHub's ids inline and the runner owns the store on disk.
  Seven new tables, not eight.
- `design/console/screens.md` described a settings drawer holding
  hosts, and the console kept the starter's Settings and Profile pages
  underneath it. The version-1 frames of 2026-09-21 drew neither, so the
  console became one screen — sidebar plus pane — and both pages were
  deleted rather than hidden, with the drawer as the later answer for
  hosts. The 2026-09-26 export then drew Settings as a page of its own
  beside the console — `/settings`, opened from the account menu, with
  Profile and Hosts as its sections and the console's pairing page behind
  Add host — and `design/console/screens.md` records that page; the drawer is gone (2026-09-26).
- `design/foundations/api-modules-and-data-model.md` said a model was a
  launch option "recorded in the log, not a column", and made the
  promotion conditional on a reader needing it per row. `restart` is that
  reader, so the note now records the promotion as decided: the three
  launch options the composer's foot row sets are folded onto
  `work_session`, which is a projection of the log and so was a replay
  rather than a backfill. "No table, no endpoint" is unchanged, and the
  flag strings each permission level maps to are catalog data beside
  `command`, not a column per agent. The surface itself is in the notes
  that own it — `design/foundations/control-plane.md` for the route and the
  fold, `design/foundations/protocol.md` for the wire.
- The coding-agent catalog seeded Claude Code with the aliases its CLI
  documents (`opus`, `sonnet`, `fable`) and gave Codex no models at all,
  on the argument that a pinned id is a list this repository has to keep
  current. Both halves changed: the seed is now one row per model each
  CLI documents, keyed by the model's full name, because the engine
  button shows a person a *generation* and an alias that moves under a
  versioned label is a pair that goes out of step on the host with
  nothing on screen saying so. `design/console/screens.md` keeps "the
  model list is the harness's own" and holds no roster; the list lives
  in `CODING_AGENTS`. The probe (`design/console/screens.md`, open question 6) is still open, and
  pinning raises what it is worth.
- `design/foundations/protocol.md` said the epoch was "a counter bumped on
  every successful connect". The in-process counter restarted at 1 with
  the API. The runner refuses an epoch that is not newer than its last,
  so after a deploy a host needed dozens of redials to get back on. The
  epoch's floor is now the control plane's clock in milliseconds. The
  same note now also says that PTY bytes are never dropped, how the
  runner's writer orders frames, and that liveness is ping/pong.
- `design/foundations/scope.md` now lists five catalog agents; Grok is the
  fifth (2026-09-25).
- `design/console/screens.md`: the repository chip's foot row was
  "Connect a repository…", back to the onboarding step. It is now
  "Manage repository access", a new-tab link to the GitHub App's
  installation page (2026-09-26).
- `design/foundations/api-modules-and-data-model.md` said the MVP never shows
  a project chip. The 2026-09-26 export puts one first on New session, with
  a New project page behind it; `design/console/screens.md` and `design/foundations/api-modules-and-data-model.md` now carry the chip, the page and
  the model (2026-09-26). The chip starts on the workspace's Unassigned
  project, where a session that names none is listed.
- `design/console/screens.md`: the project dialog and the Add host dialog
  are pages over the main column (`/projects/new`, `/projects/{id}`,
  `/hosts/new`) since the 2026-09-26 evening export, and the second rail
  item reads Automations. A project needs a repository to be saved from the
  console (2026-09-26).
- `design/console/screens.md` and `design/automations/automations.md`: those pages went
  back to dialogs over the console with the 2026-09-27 export — New
  project and Project settings, the console's Add a host, the automation
  editor as a three-step wizard — while Settings keeps its Add a host
  page. Add a host copies first and shows the instruction behind a fold,
  in the console and in onboarding (2026-09-27).
- `design/foundations/scope.md` kept routines out of the MVP whole. The
  console's automations list and its pages have their routes now, so the
  rail is whole; the automation itself — scheduler, trigger, runs — stays
  after (`design/automations/automations.md`, 2026-09-26).
- The order after the MVP was VMs with sleep tiers, the accounts model,
  then `archive/github-experience.md`'s GitHub pieces (`brief.html`, `design/foundations/scope.md`).
  On 2026-09-26 the owner set a new order: 0.2 Git/GitHub, 0.3 Kanban,
  0.4 Slack, 0.5 Mobile, 0.6 MCP/CLI/agent, 0.7 terminal and chat
  display. Multi-account (`archive/multi-account.md`) is on the list with no version yet.
  VMs are not placed. See `roadmap.md`.
- `design/console/screens.md` said version 1 has no settings page and
  that hosts would be listed later in a drawer. The 2026-09-26 frames
  draw a Settings page with a Hosts section, and
  `design/runner/hosts-settings.md` designs its backend. Two host
  behaviours changed with it: removing a host now stops the sessions
  running on it (it used to close the link and leave them `open`), and
  `GET /hosts` leaves unpaired hosts out unless `include=unpaired`
  (2026-09-26).
- `design/foundations/api-modules-and-data-model.md` kept a host's
  metadata on the `host` row: `hostname`, `os`, `arch`, `runnerVersion`,
  a `capabilities` jsonb and `lastSeenAt`, rewritten whole on every
  heartbeat. `design/runner/host-metadata.md` splits it by rate of
  change into `host_inventory`, `host_presence`, `host_network` and
  `host_event`; the old columns go in a later contract step (2026-09-26).
- `design/console/screens.md` had Settings → Hosts open the console's
  Add a host page with `?from=settings`. It now opens the same screen
  inside Settings, at `/settings/hosts/new`, with the settings sidebar
  beside it, and the host menu drops Copy host ID for now (2026-09-26).
- `design/runner/hosts-settings.md` left the host card's region or
  "local" open. It shows the city and country code of the host's
  connecting address, from DB-IP Lite, instead of a cloud region
  (2026-09-26).
- `design/foundations/scope.md` kept automations out of the MVP, and
  `design/automations/automations.md` built only their console routes. They
  are in the MVP now, designed in `design/automations/automations-architecture.md`:
  headless runs for any agent, an inbound-events hub for GitHub and later
  Slack, schedules fired by a tick, a run acting as its owner. `archive/github-experience.md` §7's
  API `POST /fire` trigger, its regex PR filters and its `claude/` branch
  prefix are not in the frames and are not built; the frames' one filter
  value per trigger and the event-dependent starting branch are
  (2026-09-27).
- The automations architecture capped **headless** runs per host; runs
  are interactive sessions until the headless drive lands, so the cap
  counts **live** runs of either drive — a run whose agent finished holds
  no place — and a run past the run limit is stopped. A run opens in the
  session pane under `/automations`, keeping the automations list beside
  it (2026-09-28).
- An automation's page opened on the large page header (44px glyph, 28px
  title) and no Back at desktop widths; the frame draws the ordinary page
  header under a Back pill, so the console does too. The same pass put the
  automations pages on the grey canvas with white cards, as the frame does,
  and drew Where it runs as rows of one card rather than stacked fields
  (2026-09-28).
- The frames draw run history only once there is a run; the console now
  draws it always, thirty empty days on a new workspace, so the pages keep
  their shape from the first visit (2026-09-28).
- `design/console/screens.md` put Project settings behind a cog. The version-1 export's settings
  glyph is two sliders, so both Settings controls in the console draw
  that, and `design/console/screens.md` keeps one glyph per meaning (2026-09-28).
- `design/foundations/control-plane.md` checked an attach ticket at redemption only. An open attachment is now
  judged again every minute (session state, membership, account standing,
  host access), and minting a ticket or restarting a session checks the
  host too, so a revoked grant ends a terminal already streaming
  (2026-09-28).
- `design/automations/automations-architecture.md` §Q6 de-duplicated deliveries by `(source, deliveryId)` alone. The
  delivery id is an unsigned header, so the raw body's SHA-256 is unique
  per source too, and GitHub `installation` events apply in the order of
  GitHub's own timestamp rather than receipt (2026-09-28).
- A host's credential ignored its owner's standing. A banned or deactivated
  owner's runner is now refused at the link handshake and closed by a heartbeat
  within a minute, and a session's git token is not minted for a creator who may
  not act (2026-09-28).
- `design/runner/host-metadata.md`'s retention periods, the pairing token's lifetime and cap (`design/foundations/scope.md`, `design/runner/runner-install-and-update.md`) and
  the API's default and auth-failure rate limits were fixed in code. They are
  now deploy-tunable through the root `.env` (`RETENTION_*`, `HOSTS_*`,
  `RATE_LIMIT_*`), with the product's numbers as the defaults (2026-09-29).
- `design/console/screens.md`'s composer drew a paperclip wired to nothing; it now attaches images
  to the first task (`design/foundations/control-plane.md`) (2026-09-28).
- `design/runner/runner.md` had the runner build a session's tmux session
  last, after the stores and the worktree, and `session.started` therefore
  meant "the agent is up". Every second of the clone was then a spinner, and
  the console's attach either waited for the whole create or was refused. On
  2026-10-01 the terminal became the first stage: `session.started` means the
  session has a pane, an attach is served while the create is still running,
  and the worktree moved into a hidden directory so Spotlight stops indexing
  it while the agent boots. Recorded in `design/foundations/protocol.md`, `design/runner/runner.md`, `design/console/screens.md` and the MVP decision log.


- `design/runner/runner.md` had a store's first clone be blobless
  (`--filter=blob:none`) and the whole of a create's network work happen
  after Send. On 2026-10-02 the first clone became shallow at the base and
  deepened in the background into the same blobless store, and New session
  started sending `repository.prepare` when a host and a repository are
  picked, so the clone and the spare worktree are made while the prompt is
  written (`design/runner/runner.md` §5, `design/foundations/protocol.md`, `design/console/screens.md`; measured in `research/session-boot-time.md`).
- `design/foundations/control-plane.md`, `design/foundations/protocol.md` and `design/console/screens.md` let a session take images only; on 2026-10-04 it takes files
  (images, PDF, text) judged by their bytes, and a runner that does not
  announce `session.files` is still sent images only (`design/foundations/protocol.md`, `design/runner/runner.md`, `design/foundations/control-plane.md`, `design/console/screens.md`, `design/foundations/security-checklist.md`).
- `roadmap.md` placed a kanban board in 0.3. On 2026-10-05 the design
  export drew it as Plan (tasks, goals, a calendar) and the owner put it
  in the MVP (`design/plan/plan.md`); 0.2 with pull requests is next.
- `design/plan/plan.md` and `design/plan/plan-tasks-and-goals.md` put Plan behind a `plan` release flag, with a task summary
  endpoint, a `'task'` session origin and an automation occurrences
  endpoint. The first version shipped with none of them: no flag, the
  board's one read serves every count, a task's session is a person's and
  its link records the task, and the console computes automation runs
  (`design/plan/plan.md`, "As built").
- `design/plan/plan.md`, `design/plan/plan-product.md` and `design/plan/plan-tasks-and-goals.md` named Plan's grouping of tasks **goals**. The 2026-10-13
  export renamed them milestones, and the owner had the rename go all the
  way down, tables and routes included (`design/plan/plan-milestones-stats-accounts.md`).
- `design/plan/plan-milestones-stats-accounts.md` first gave Plan's console a Stats view, a project overview, a
  project list in the sidebar, a Blocked row on tasks and a toggle per
  Google account. The owner had the console match the 2026-10-13 `Tasks`
  frame instead (2026-10-13): Tasks, Milestones (the timeline alone) and
  Calendar, nothing more. The API pieces stay for the agents' Projects
  section (`design/plan/plan-milestones-stats-accounts.md`, "Settled since").
- `design/plan/plan-calendar.md` had a Google event open read-only with only "Open in Google
  Calendar". Since 2026-10-20 a Google event that is a video meeting
  (Meet, or Zoom, Teams or Webex through an add-on or a link pasted
  in the location or description) also offers
  Join meeting from the calendar; the layer is still read-only
  (`design/plan/plan-calendar.md` §1, §5).
- `research/reviewing-at-agent-speed.md`'s first version proposed protecting the reviewer and the
  evening: a WIP limit on agent PRs, quiet hours, overnight holds. The
  owner rejected it the same day (2026-09-27): the product is for people
  who push hard. `research/reviewing-at-agent-speed.md` now goes after the review bottleneck instead,
  with lanes, auto-merge for easy PRs, and a review session prepared
  with the context.
- `research/reviewing-at-agent-speed.md` then settled its own questions with the owner (2026-09-27):
  Jev picks the lane, and each lane has an agent (verification, summary,
  full review); review is an automation with the agent picked in its
  Agent step; auto-merge covers every PR that passes. The same day it
  said the Oppenheimer App would approve as its own reviewer; on
  2026-09-28 the owner changed that: we approve and merge in the user's
  name, with their own authorization, and when GitHub will not allow it
  the PR waits.
- `globals.css` made the console's ground white. Since 2026-10-06 it is
  the export's grey under every page, and the shell, not the screen, draws
  each page at the route's measure ("The design", below).
- `design/console/screens.md` had the console learn of every change it
  does not cause by polling. On 2026-10-06 a workspace event stream was
  added, behind the `workspace_event_stream` flag, and the polls it covers
  stand down while it is live and poll again when it drops
  (`design/foundations/control-plane.md`, `design/console/screens.md`). Issue #239 asked which version
  it belongs to: the MVP, since the polls it speeds up are the MVP's own.
- `design/pull-requests/pull-requests.md` had the queue read every repository
  the installation reaches, so your pull requests and the reviews asked
  of you came from anywhere while Watching stayed opt-in. It now reads
  what the reader watches and nothing wider; the wider reach returns as
  one search rather than a listing per repository. That note holds the
  rule and what the reach cost (issue #247).
- `design/foundations/auth.md` had a terminal open only to a member of the
  session's workspace. Since 2026-10-08 a member can share one with a
  link, to watch or to type, for anyone, any account or named people
  (`design/sessions/session-share-links.md`). The link's ticket is judged
  as its creator's, so it opens nothing they could not.
- `design/sessions/session-share-links.md` built sharing on 2026-10-08 as
  bearer links (anyone signed out, any account, or named people; the
  secret shown once). On 2026-10-13 it was rebuilt to the `ShareSession`
  design: one share per session at one address, named people or anyone
  signed in, write for named people for a day at most. The note keeps the
  links under Superseded.
- `archive/multi-account.md` described Orca as a viewer over files the vendor CLI owns.
  Its source shows that holds for the default login only: for a managed
  account Orca captures, stores and refreshes the token itself. `archive/multi-account.md`
  says so in a correction under that paragraph, and its rule that the
  platform never reads the credential file is now a deliberate
  difference from Orca (`research/orca-web-auth-and-cross-host-logins.md`).
- `design/pull-requests/pull-requests.md` §6 said a repository the App is not
  installed on does not appear in the queue. On 2026-10-08 the owner
  pointed at organisations where it never will be: such a repository's
  PRs now fill the same queue row by a search on the person's own
  token, opt-in and kept encrypted in the control plane, with their
  notifications as the wake-up; private repositories take a second,
  read-only token (§6.1). The App stays the main path; sessions and
  `archive/github-app-install.md` are unchanged (#271).
- `design/foundations/protocol.md` said the browser never reaches the runner
  directly, every byte going through the relay. On 2026-10-11 the owner
  made the session's latency the priority: `design/runner/direct-terminal-path.md`
  adds a WebRTC data channel from browser to runner, started after the
  relay path and falling back to it (built the same day, behind the
  `terminal_direct_path` flag), and the console now draws predictable keys
  before their echo. The relay still admits every attachment.
- `design/runner/direct-terminal-path.md` bound the direct channel to the
  DTLS fingerprints in the signalling, which the control plane relays, so a
  compromised control plane could sit in the middle of it. On 2026-10-31 the
  owner asked for as much peer to peer as possible and a handshake to harden
  it: `design/runner/peer-to-peer-and-the-host-proof.md` has the host sign
  both fingerprints with its pairing key on every channel, the browser pin
  the key per host, and orders what moves off the control plane next.
- `design/console/screens.md` said a deleted session's row stays until
  the host confirms the close. On 2026-10-11 the owner asked for delete
  to feel immediate: the row leaves on the click and comes back only if
  the close cannot happen. A session removed on its host (by hand, or by
  `runner sessions close`) now closes on Delete or Restart instead of
  being stuck for ever.
- `design/console/screens.md` said selecting text needs Shift-drag
  (Option-drag on macOS), because tmux owns plain drags. On 2026-10-11
  the owner could not copy a plain-drag highlight: tmux copied it to its
  own buffer and the console dropped the OSC 52 that carried it out. tmux
  now runs with `set-clipboard on` and the console writes OSC 52 to the
  clipboard (writes only, never reads), so a plain drag copies on release.
- `design/console/screens.md` had onboarding's Add a host step and the
  console's Add a host dialog lead with Copy install command and Copy
  agent prompt, the instruction behind an Inspect fold and one status
  line. Since 2026-10-13 both lead with the agent prompt (Copy prompt, the
  text behind a fold), fold the command behind "Install manually instead"
  and show a Connection list: Runner installed, then Host connected. The
  export's Tools on PATH row waits for the wire to carry a host's tools.
  Settings' Add a host page keeps the panel with both forms.
- `design/pull-requests/pull-requests.md` (version 1 scope, 2026-10-05) put a
  summary agent's brief on every pull request, and the 2026-10-05 frames
  opened one on a Briefing with a lane switcher and a review session. On
  2026-10-13 the owner took the 2026-10-13 frames without their chat,
  review agent or Employees: a pull request is **Description and
  Changes**, the description is the author's own beside the rail (merge
  status, comments, reviews, checks), and there is no generated summary
  until the chat comes (0.7). The frame's status strip above the
  description was built and dropped the next day for the rail. The queue filters by repository,
  Difficulty, Checks and Waiting in a fixed order (Deep first, then the
  longest wait); Submit review splits **Approve** from **Approve and
  merge**, which turns on GitHub's auto-merge when it cannot merge yet;
  the activity timeline, the Briefing and the Merge confidence
  score are gone; watched repositories are set in Settings only
  (`design/pull-requests/pull-requests.md`, "The screens as built").
  On 2026-10-14 the review session came back without the review agent:
  a pull request's **Chat** tab starts Claude Code on one of the reader's
  hosts, in a worktree of the head branch, on a prompt that opens with a
  two-or-three-line take and waits, and then shows its terminal with an
  input line under it; review sessions are listed under **For review** in
  the Pull requests sidebar and never under Sessions. That is §4's *Check
  out in a session* decided as 0.2.
- `design/foundations/api-modules-and-data-model.md` held a project to at
  least one repository, and the console would not save one without (the
  2026-09-26 line above). On 2026-10-14 the owner allowed a project with
  no repository: it is a place for tasks, milestones, memory and sessions,
  and folder and terminal sessions need none. A project that holds
  repositories still offers a default among them (`PROJECTS_006`). The
  Unassigned project keeps that name.
- `design/console/screens.md` opened New session on the `full`
  permission level every visit and never remembered it. On 2026-10-14 the
  owner made it open on `auto` and remember the last level picked, like
  the other chips.
- `design/console/screens.md` never remembered New session's repository
  and branch, and let the landing project's default host, agent and
  repository replace the last visit's choices. On 2026-10-22 the owner made
  every chip open on its last choice: the scope is remembered, and the
  landing project fills only the chips the memory left empty. Picking a
  project on the screen, or naming one in the address, still applies all
  its defaults.
- `design/foundations/scope.md` made every session a worktree, the blank
  terminal included, under `~/oppenheimer-ai/workspaces/<repo>/`. On
  2026-10-14 the owner made the place a choice, a new worktree or a folder
  already on the host, and moved the runner's work to `~/oppenheimer/`
  as `<account>/<workspace>/{repos, agents, sessions}`
  (`design/sessions/session-places.md`). The same day the account level's
  name was settled as the id the runner receives when it is paired
  (`POST /hosts/register` answers it), so `session.create` and
  `repository.prepare` carry the workspace only (`design/sessions/session-places.md` §2, §5).
- The agent catalog mapped Claude Code's `auto` level to
  `--permission-mode acceptEdits`, which prompts on every shell command,
  and review sessions launched at `ask` (both left open in
  `design/automations/automations-architecture.md` and
  `research/headless-runs-draft.md`). On 2026-10-15 the owner made `auto`
  Claude Code's own auto mode (`--permission-mode auto`), which checks each
  action before it runs, and made it the level review sessions start at.
- A session started from a task's Start session dialog launched its agent
  at `full` (`--permission-mode bypassPermissions` for Claude Code). On
  2026-11-05 the owner made it start at `auto`, as every other session
  does; `full` stays a choice in the new-session form.
- On 2026-10-16 the owner dropped the review session's input row, which
  doubled the agent's own prompt; the Chat tab is now the plain session
  pane (`design/pull-requests/pull-requests.md`).
- `design/bots/bots.md` ran a bot as a headless turn on its home host;
  on 2026-10-15 its loop moved into Oppenheimer (`design/bots/bots.md`, "Decided").
- `design/bots/bots.md` let a bot keep Claude Code's `WebFetch` and subagents. On
  2026-10-15 both were turned off: the fetch reached the server's private
  network, and subagents searched the server's disk (`design/bots/bots.md`, "Decided").
- `design/bots/bots.md`'s system prompt was the bot's soul, instructions and memory. On
  2026-10-15 it became ours from the first line, with a closed list of
  what the bot can do and the sender's time, home host and hosts, and a
  turn stops after 4 minutes (`design/bots/bots.md`, "Decided").
- `design/bots/bots.md` had a bot save to the general memory only what it happened to
  notice, and a new bot asked for its job without saying what it could do.
  On 2026-11-10 every turn asks what it learned about the person, for the
  general memory, and a new bot's greeting lists what it can do from the
  tools its turn offers (`design/bots/bots.md`, "Decided").
- `design/bots/bots.md` gave a new bot a calm, flat `SOUL.md` and a first name it kept.
  On 2026-11-10 the soul became friendly and proactive, after OpenClaw's
  default, and the first name a placeholder: its first chat asks the
  person what to call it (`design/bots/bots.md`, "Decided").
- `design/bots/bots.md` ran bots on three providers, each on a workspace's API key. On
  2026-10-15 ChatGPT became a fourth, signed in with a ChatGPT subscription
  through OpenAI's device code flow, the way OpenClaw and the Codex CLI do
  (`design/bots/bots.md`, §2 and "Decided").
- `design/bots/bots.md`'s system prompt ended with the moment the turn ran in: the
  sender's time, the home host and the hosts. On 2026-10-15 that moved to
  a `<turn_context>` block opening each turn's message, so the system
  prompt is the same bytes every turn and the provider's prompt cache
  hits (`design/bots/bots.md`, "Decided").
- `design/bots/bots.md` sent a turn the bot's last 40 messages and dropped everything
  older without a word. On 2026-10-15 history became a token budget
  (24,000 tokens) opened by a stored summary of the older messages, which
  a `bot-summaries` job writes with the bot's own model once they pass the
  budget with headroom (`design/bots/bots.md` §2, "Decided"). The chat still shows every
  message.
- `design/bots/bots.md` named a bot's last settings page Runs on (Works on from slice
  3), and its picks, the colour and sidebar group on Profile included,
  saved on the click. On 2026-10-16 the owner, testing it, read Runs on as
  where the bot runs: the page is **Home host** now, says the bot always
  runs in Oppenheimer and the home host is only where its sessions start
  when no machine is named, offers No home host, and every bot settings
  page saves a draft with Save (`design/bots/bots.md` §1, "Decided").
- `design/bots/bots.md` named a blank bot "New Bot" and had it ask for its job in one
  line. On 2026-10-16 a blank bot takes the next of twenty first names
  ("Juno", "Milo"…), and its first chat walks it through learning one
  job, writing its own INSTRUCTIONS.md and description, and offering a
  first task (`design/bots/bots.md` §1, "Decided"; `research/lessons-from-grok-bot.md` §6).
- `design/plan/plan-milestones-stats-accounts.md` ran a project's
  milestone bar on to ten days past its last milestone, which read as the
  bar overshooting the dates. On 2026-10-15 the owner had it end on the last
  milestone's day, as a timeline bar does in Notion; the three-week lead-in
  before the first milestone or today stays (`design/plan/plan-milestones-stats-accounts.md` §1).
- `design/runner/runner.md` §10 said an agent CLI that is not installed is
  left alone and that OpenCode is never updated, because its updater asks.
  On 2026-10-12 the runner learned to install agent CLIs and `gh` when the
  person asks (`runner agents install`, `runner tools install gh`), user-level
  and without sudo, from install entries in the catalog; and OpenCode joins
  the hourly updates, told its install method so it does not ask. `git` and
  `tmux` stay with the package manager. The host installer now asks which
  agent CLIs to install, defaulting to Claude Code and gh, so the Add host
  command leaves a host ready to run a session (`design/runner/runner-install-and-update.md` §2).
  Developing Oppenheimer itself on a new machine is one command,
  `scripts/dev/bootstrap.sh`, with `mise.toml` pinning the toolchain.
- `design/runner/runner.md` §10 (2026-10-12) installed Claude Code and
  OpenCode by running their vendors' install scripts, fetched to a file
  first but checked by nothing. On 2026-10-17 Claude Code installs from its
  latest release binary instead, verified against the SHA-256 in that
  release's manifest before the binary runs its own `claude install`, and
  `gh` shares the same check; no Claude Code script runs. OpenCode keeps
  its script for now, because its releases publish no checksum for the CLI
  (`design/runner/runner.md` open question 11).
- `design/console/voice.md` planned slice 3 as the task dialog, the terminal
  paste, a hotkey and a dictionary, and said the recorder's `AudioWorklet`
  would come when it moved to the kit. On 2026-10-17 the owner asked for
  dictation in every prose input as one shared piece: the fields shipped
  first (the kit's `dictation` concern), the rest stays for later, and the
  recorder kept `ScriptProcessorNode` ("Dictate everywhere as built").
- `design/console/voice.md` said the polish is skipped when the raw transcript
  is clean and short, and that the ChatGPT route's names reach it only
  through the polish. On 2026-10-18 (#393) every clip is polished, with a
  light-touch brief modelled on Wispr Flow, and the names also go to an
  OpenAI-compatible speech server as its `prompt` ("Dictation quality,
  first pass").
- `design/console/voice.md` shipped `voice_dictation` as a release flag,
  default off. On 2026-10-18 it became an `ops` flag defaulting to `true`,
  the feature's kill switch.
- `design/runner/runner-install-and-update.md` had `runner uninstall` exit 0 when the control plane could not
  be told, with a hint naming `DELETE /v1/hosts/{id}` and no console
  control. On 2026-10-18, after an owner's uninstall hid a failed
  revocation (issue #394), it exits 7 (`PAIR_009`), prints the underlying
  failure, and points at Settings → Hosts → Remove or
  `DELETE /api/v1/hosts/{id}`; `register` on a paired host names both
  origins and the commands that move it (`design/runner/runner-install-and-update.md` §4).
- `design/runner/hosts-settings.md` had removing a host only stop its
  sessions, every checkout kept. On 2026-10-18 the owner, testing on a
  host, asked for a way to stop everything and start again: the remove
  dialog has an "Also delete everything on this machine" box, and an
  online host then closes every session, worktrees removed and nothing
  pushed (`design/runner/hosts-settings.md`, "Remove can also clean the machine up").
- `design/foundations/control-plane.md`'s hello reconciliation sent again only a launch the host never
  carried out, so a close lost with a dropped link was never re-sent and a
  deleted session came back in the console. On 2026-10-18 the fold keeps a
  close owed (and the host's refusal of it) as columns, the hello sends an
  owed close again, a restart request supersedes it, and the console draws
  such a row as deleting or refused instead of bringing it back as it was
  (`design/foundations/control-plane.md`, "A close is owed until the host answers it"; `design/foundations/protocol.md`, "Hello").
- `design/foundations/control-plane.md` keyed the `session.stopped` a hello records for a lost pane by the
  runner's `runId` alone, so a replayed hello wrote it once. That also
  merged a second loss of the same pane, after a restart, on a later link of
  the same runner process, into the first, and the session stayed open on a
  pane that was gone. On 2026-10-31 the key is the run and the link's epoch,
  and the entry is written only while the row is still open and not stopped
  under its lock (`design/foundations/control-plane.md`, "Hello reconciliation").
- `design/bots/bots.md`: a bot with no provider named, or on one with
  no key, fell back to the first keyed provider in catalog order, so a
  workspace with GLM and ChatGPT opened its bots on GLM. On 2026-10-18 the
  owner asked for ChatGPT instead: the fallback order is Anthropic,
  ChatGPT, OpenAI, GLM (`BOT_PROVIDER_PREFERENCE`).
- `design/bots/bots.md` had `ask_bot` give another bot a task and wait for its answer.
  On 2026-10-18 it was built so the answer comes back as a new turn of the
  asker instead: one turn per bot runs at a time and a turn has four
  minutes, so an ask that waited could time out or leave two bots waiting
  on each other. The sender is recorded rather than claimed, messages
  holding a credential are refused, and the chain is decided under a lock,
  from `research/agent-coordination-experiments.md` (`design/bots/bots.md` §4.6, "Decided").
- `design/runner/runner.md` §10 (2026-10-17) kept OpenCode on
  `opencode.ai/install`, which checks nothing, and its hourly update on
  `upgrade --method curl`, which reruns that script. On 2026-10-18 the
  owner, answering the review's "verify downloaded vendor installers",
  moved it to its npm package `opencode-ai` under `~/.local`, checked
  against the registry's integrity hash as Codex and Grok are, so no agent
  install runs a script it downloaded. Its update is `--method npm`, with
  npm pointed at the prefix the executable lives under; an OpenCode in
  `~/.opencode/bin` is left to its own autoupdate (`design/runner/runner.md` open question 11,
  "Decided").
- `design/bots/bot-routines.md` decided on 2026-10-16 that bot
  routines had no spend guard: the run budget and the overlap guard held
  the cost. On 2026-10-18 the owner asked routines to behave as Grok
  Bot's do, and the guard is back: a nudge, then a pause of every routine
  of the bot when nobody reads what they say. In the same review the
  bot's routine tool lost its per-action table for one consent rule
  (only `list` and `pause` run without a card), and routine changes,
  runs and failures became one activity event written by one listener
  (`design/bots/bot-routines.md` §4, §6, "Decided").
- 2026-10-18, building bot routines' slice C: a routine's activity lines
  belong to no turn, so a turn's several changes are not folded into one
  "Routines in this change" group yet, and a routine turn that failed is
  shown by its turn rather than by a second `failed` notice (`design/bots/bot-routines.md` §4 "In the
  chat", "Decided").
- `design/bots/bots.md` §4.4 (2026-10-15) built the GitHub reads only,
  and a bot told its owner it could not merge a pull request it had
  reported ready. On 2026-10-20 the asking writes of the table were built
  (comment, review, merge, review session), and issues were added to the
  table: `list_issues`, `get_issue`, and the asking `create_issue` and
  `comment_on_issue`, under the `pulls:*` scopes and the App's new Issues
  permission. A bot's merge is pinned to the head its card showed.
- `design/bots/bots.md` §4 said a bot "can never do more than the
  person who owns it may do", but no tool checked the owner's roles: only
  a token's scopes narrowed a turn. On 2026-10-20, after the review of the
  pull request writes, the owner's live roles are checked on every call
  and every approved run; a tool they lack stays offered and its call is
  refused, naming the permission to ask for (`design/bots/bots.md` §4).
- `design/runner/runner.md` §5 (2026-10-18) marked a session's folder
  trusted in Claude Code only for a launch at Approve for me or Full
  access, leaving Ask on "do you trust this folder?". On 2026-10-20 the
  owner asked for every session to start pre-trusted: the runner marks
  the folder before every launch and restart, whatever the permission
  (`design/runner/runner.md`, "Every launch starts in a trusted folder").
- The MVP decided "the session view stays a terminal; the Agent SDK stays
  out". On 2026-10-21 a proof of concept added a chat view beside it,
  behind `session_chat_view`: the terminal is still the session view and
  the agent still runs unmodified in tmux, and the chat is read off the
  agent's own transcript, which the runner follows while a browser is
  attached; nothing drives the agent but the PTY
  (`design/sessions/terminal-and-chat.md`, "Proof of concept").
- `design/bots/bots.md` §7 listed attachments as not built. On
  2026-10-21 (issue #426) images were built (§3.1): a bot on Anthropic,
  OpenAI or ChatGPT reads PNG, JPEG, GIF and WebP sent with a message; GLM
  refuses them. Other files stay unbuilt.
- `design/bots/bots.md` §1 (2026-10-15) gave a bot a closed list
  ending "no shell, no files … say so and stop", so a bot asked to run a
  build turned it down though `start_session` would do it. On 2026-10-21
  a turn that may start a session gets a "Working on code through
  sessions" section: code work goes to a coding agent on a host, the
  closed list points there, and a turn without the tool keeps the plain
  refusal (`design/bots/bots.md` §1, "Decided").
- `.agents/rules/feature-flags.md` and the catalog had a new feature's flag
  default to `false`, with `true` only for a kill switch over something
  live. On 2026-10-22 the owner asked for every flag to be on by default:
  every boolean flag's `defaultValue` is `true` and `pnpm check:flags`
  fails one that is not, so `workspace_event_stream`,
  `terminal_direct_path` and `session_chat_view` now serve on until
  targeting turns them off or narrows them. `scripts/evals/feature-flags/`
  checks that an agent launching a feature follows it.
- `design/channels/slack-sessions.md` was the Slack integration on its own. On
  2026-10-22 bots gained channels (`design/channels/channels.md`): WhatsApp,
  Slack and email behind one interface, with WhatsApp first as a linked
  device of a number the owner has. Slack as a way to reach a bot is now
  that note's Slack channel; 0.4 keeps its questions about sessions.
- `design/channels/channels.md` bound each channel account to one bot; on
  2026-10-24 routes replaced that (`design/channels/customers-and-routes.md`).
- `design/channels/channels.md` put WhatsApp first and email as a mailbox you
  own; on 2026-10-29 email came first, as an address of the bot's own,
  and the same day reading your own mailboxes went ahead of every channel
  (`design/channels/mail.md`), narrowed to Gmail with drafts and sends.
- `design/channels/mail.md` §3.4 planned a send's files from the bot's chat,
  its documents and its turn as well as from mail; slice 2 (2026-10-29)
  sends files from mail only, and a draft is answered in the chat as text
  with its Gmail link rather than a card (mail.md, "Decided"). The same day
  the chat's images became attachable and the draft got its card; the
  bot's documents and a turn's files stay out (mail.md, "Decided").
- `design/bots/bots.md` §4.7 planned `delegate` as a subagent for a
  long job whose result arrived later as a message. On 2026-10-22 (issue
  #444) it was built as subagents inside the turn: up to 4 read-only
  children in parallel, bounded and stopped with the turn, whose answers
  the bot reads as data and answers from in the same reply (`design/bots/bots.md`, "Decided").
- `design/bots/bot-routines.md` decided on 2026-10-16 that "when a
  session ends" reaches a bot only as a routine's trigger, with no watch
  table. On 2026-10-22 (issue #445) the owner asked for a bot to subscribe
  to the sessions it delegates, as Grok Bot's watchers do, and to be woken
  when they finish, fail, are stopped or need input. A
  `bot_subscription` now follows one session for the bot that started or
  watched it, and every wake is still a queued turn
  (`design/bots/bot-subscriptions.md`, `design/bots/bot-routines.md` §5).
- `design/sessions/terminal-and-chat.md` had the relay never send the chat
  through a share link, so a guest saw only the terminal. On 2026-10-23
  the owner asked for the shared page to have the chat view too: the
  relay judges the flag as the sharer, and the guest gets Terminal / Chat,
  read-only on a read share (0.7, "Wire").
- The console used to open on New session (`/sessions/new`) with Sessions
  first in the rail. On 2026-10-25 Employees moved to the top of the
  rail's default order, and the console opens on the rail's first item,
  so a reader who drags another item to the top opens there instead
  (`design/console/screens.md`, `design/bots/bots.md`).
- New session's chips used to sit in a grey band fused to the top of a
  tall composer, under a line saying what sending would do. On
  2026-10-26 it became one box at the pane's foot with a row of choices
  under it and the project over it, and a session's name, state, Terminal
  / Chat and Share moved from the terminal's status line to a bar over it
  (`design/console/screens.md`).
- `design/bots/bots-in-sections.md` decided on 2026-10-26 that only
  Pull requests opens a bot's chat inside the section, and that Sessions,
  Automations and Plan send the reader to Employees, as the export's frames
  link them. Later that day the owner, clicking a bot in Sessions, asked to
  stay on the page: every section now opens the chat in place, under its
  own address and sidebar (`design/bots/bots-in-sections.md`, "Decided").
- New session's Where and Host were two chips. On 2026-10-26 the owner
  asked for the export's one chip, the host and where on it ("mac-studio ·
  New worktree", the hosts and a Start in pane per host); the box took a
  session chat's height, and the models dropped "Claude" from their names
  ("Opus 5.5") (`design/console/screens.md`).
- `design/foundations/scope.md` said, from 2026-09-23 (#56), that a session
  checks out one repository, because the runner made one worktree per
  session and refused a create with two. On 2026-10-26 the owner lifted the
  cap: the runner makes one worktree per checkout, each in its own directory
  of the session folder, and a session checks out up to five repositories
  (`MAX_SESSION_CHECKOUTS`), the first being where the agent starts unless
  another is named. The bound exists because each checkout is a clone and a
  worktree on the host, and the picker has to stay readable. `SESSIONS_010`
  keeps its code and refuses a repository added to a running session,
  since the wire cannot add a worktree to a live one. Recorded in `design/foundations/scope.md` and the MVP
  decision log.
- The preview pane the session frame opens beside a terminal was not
  built. On 2026-10-26 the owner asked for the Simulator in it: a
  session's host offers simulators and emulators (`RUNNER_DEVICES`), each
  session holds one, its agent drives it through Argent and the reader
  watches and taps it in the pane, its screen relayed over the link as one
  more attachment kind (`design/console/screens.md`,
  `research/device-streaming.md`). The Browser tab is still not built.
- `design/console/inbox.md` §4 had the cross-bot approvals read list the
  bots the caller may update. Built on 2026-10-26, it lists the bots the
  caller may read, as the per-bot read it mirrors does; deciding a card
  still asks `update`.
- `design/console/inbox.md` §3 keyed a session by `observedSince`, which
  only a blocked agent has. Built on 2026-10-26, a failed or stuck launch is
  keyed by its lifecycle's change count (`stateSeq`) instead, and the API
  added both fields to a session and `headSha` to a pull request row.
- `design/console/inbox.md` §5 and Decided 1 made the Inbox the rail's
  first item at `/inbox`, with its list in the console's sidebar and the
  item in hand as a card under a greeting and a log. The 2026-10-29 export
  moved it into Plan, and on 2026-10-29 the owner asked for it to look
  like a mail inbox: it is Plan's first section at `/plan/inbox` (the old
  address redirects), the rail item is gone, the console still lands on it,
  and the pane is a list column (search, unread rows with sender, subject
  and a line of body) beside a reading pane (a toolbar, the item as a
  message). The log is gone with the greeting; Show done is the record.
- `design/pull-requests/pull-requests.md` §6.1 (2026-10-08) pictured one
  notifications token and one optional token for private repositories. On
  2026-10-26 the owner asked for several organisations and, inside one, a
  token per repository if need be: a person adds any number of tokens, each
  opens whatever repositories GitHub says it does, and each repository is
  read with one key chosen at read time (the App, else a pinned token, else
  the narrowest). The notifications wake-up is left for later (§6.2).
- Preview URLs were parked after the MVP (`archive/mvp.md` §9). On 2026-10-27
  the owner asked for the Browser tab, through "tunnel technology like
  Cloudflare, Vercel or ngrok"; offered the runner's own link as that
  tunnel, they chose it, asking that an app with an API work. A preview is
  an origin per session and port on a preview domain of its own, served by
  the relay through the link, the app seeing `localhost` and its API behind
  the dev server's proxy; cloudflared and ngrok wait for public share links
  (`design/sessions/session-previews.md`).
- `research/cloud-agents.md` §5 proposed a cloud session as a third
  place of `work_session`. On 2026-10-26 Cursor's cloud agents landed as
  their own module and table instead, since a vendor's agent has no host,
  terminal or checkout to fold (`design/sessions/cloud-agents.md`), and F23
  gained a line saying a vendor API key the control plane uses itself is
  not the subscription sign-in it forbids (`archive/security-review.md`). On
  2026-10-27 the owner asked for cloud sessions where the other sessions
  are, chosen in New session's place picker, and §5 came back: a cloud
  session is a `work_session` in place `cloud` with no host, its vendor
  run beside it in `session_cloud_run`, its row in the sidebar opening
  the vendor (`design/sessions/cloud-agents.md`, `design/sessions/session-places.md`).
  On 2026-10-28, with Claude Code's cloud on `main` as the same place
  started by a host, the owner kept both: two kinds of the one `cloud`
  place, with a host or without, and Grok's to come
  (`design/sessions/cloud-agents.md`, "Two kinds of cloud session").
- Bots ran on Anthropic, GLM, OpenAI and ChatGPT. On 2026-10-26 Grok (xAI)
  joined them on the OpenAI engine (`design/bots/bots.md`).
- `design/bots/bots.md` §4.2 planned `read_session` as "a session's
  recent output". Built on 2026-10-27 (issue #493), it reads the session's
  event log in words, never the terminal or the agent's conversation, which
  stay on the host; `send_to_session` came with it, gated on the agent
  waiting at its prompt and logged with the bot as sender, and so did
  `answer_session`, which the table did not have. On 2026-11-07 a bot
  answered only what its instructions settled; on 2026-11-10 it unblocks
  the sessions it follows itself. That day a destructive approval was first
  always a card; the owner then made it the bot's preset's call: Full access
  acts on its own with its reasoning, Approve for me asks
  (`design/bots/bots.md`).
- `research/cloud-agents.md` §5B ordered cloud places Cursor first, then
  Claude, and said Claude would give no status. On 2026-10-27 the owner
  asked for Claude end to end first: a `cloud` place started by the host's
  runner with `claude --cloud`, and its status reported from claude.ai by
  `apps/extension` (`design/sessions/session-places.md` §7,
  `design/sessions/cloud-agents.md`).
- `design/console/screens.md` had an empty project show in the sidebar
  with an empty row and a link to start a session. On 2026-10-28 the owner
  asked for the sidebar to list only projects that hold sessions: an empty
  project is not drawn (New session and the project filter still reach
  it), and a sidebar with projects but no session says so in one line.
- `design/bots/bots-in-sections.md` had a section's Bots plus make a
  blank bot placed there, and placing or hiding any other bot happen in its
  Settings → Profile. On 2026-10-28 the owner asked to manage each page's
  bots from the page: the plus opens a menu with New bot and a check per
  bot for this section, and a row's ellipsis hides it from the section
  (slice D).
- `design/sessions/session-places.md` §7 had Claude Code's cloud only as a
  place in a host's Start in pane. It is now also the Claude Code row under
  Cloud, which picks a host that can start it (2026-10-28).
- `design/sessions/session-places.md` §7's Claude Code row picked the host
  for the reader. It now opens a *Start from* pane where the reader picks
  any host that can, and the engine button offers only Claude Code's models
  in that place (2026-10-28).
- Grok offered sessions 4.7 and 4.6 with six effort levels, `minimal` to
  `max`, and bots 4.7 and Grok Build 0.1 starting on `medium`. On
  2026-10-28 the owner asked for a better Grok catalogue: sessions offer
  4.7, 4.6 and 4.5 and bots add 4.6 and 4.5, each with the levels its own
  menu has (grok 1.0.70 refuses the rest; 4.5 stops at high), `high` the
  default everywhere (`design/console/screens.md`,
  `design/bots/bots.md`).
- 2026-10-28 the owner asked for images in the chats to look and open the
  way Claude's own chat shows them: a bot's images open in a viewer over
  the chat instead of a new tab, and a session's chat, which only counted
  pasted images, now shows them and the screenshots the agent reads, from
  a preview the runner sends within the link's entry bound
  (`design/sessions/terminal-and-chat.md`, `design/bots/bots.md`).
- `design/sessions/cloud-agents.md` had cloud sessions start from New session
  alone. On 2026-10-29 the owner asked for them in Plan's tasks and in the
  automations: Start session and an automation's revision pick where the
  session runs (on a host, Claude Code's cloud from a host, Cursor's with no
  host), and a run with no key for its vendor pauses the automation
  (`cloud_key_missing`; `design/sessions/session-places.md`,
  `design/plan/plan-product.md`, `design/automations/automations.md`).
- `design/sessions/cloud-agents.md` had a Claude Code cloud session take a task
  and nothing else: a first task's files are saved on the host, which the
  cloud never sees, so the console dropped them. On 2026-10-29 the owner
  asked for them to reach the cloud's agent. The API keeps them in its
  storage under the session, and the task ends with a `curl` line per file
  on a short, day-long link served by the API
  (`GET /v1/cloud-files/{token}`), minted again on every launch; the
  environment's network policy has to allow the API's host
  (`design/sessions/cloud-agents.md`, "Files for a cloud session").
- 2026-10-28 the owner asked for bots to send images back: `show_image`
  fetches an image from the web by its address (the only images a bot,
  which has no files, can reach), stores it as the chat's own and draws it
  in the bot's answer (`design/bots/bots.md` §4.7).
- `design/sessions/session-places.md` §2 put a workspace's stores and
  sessions in `repos/` and `sessions/`, and kept Spotlight out with
  `.metadata_never_index` at the work folder's root. The MVP decision log
  had already measured that marker as not working (2026-10-01), and the
  hidden `.worktrees/` that did work was lost with the move to the work
  folder: on a Mac host every session's checkout, `node_modules` included,
  was indexed again. On 2026-10-28 the two directories became
  `repos.noindex/` and `sessions.noindex/`, the suffix Spotlight skips (as
  Xcode's DerivedData and Orca do), layout version 3, with no migration
  (`design/sessions/session-places.md` §2).
- A bot's tool answer was cut to its first 12,000 characters. On
  2026-10-29, from Grok Bot's harness (`research/lessons-from-grok-bot.md`
  §9), it keeps its start and its end within that, since a session's
  error is at the end; and a failed turn records a kind, so the chat no
  longer offers Retry where the same message fails again
  (`design/bots/bots.md` §2–§4).
- A bot's permissions are set in Settings → Permissions, tool by tool, and a
  yes on a card can reach past its call: *Always allow for* the repository,
  project or session it acts on, or *Always allow* for the tool; merging
  stays per call. Plain-language rules are read by a reviewer on the bot's
  own model before an asking call, an ask rule winning and a failed review
  asking. 2026-10-29, from Grok Bot's approvals
  (`research/lessons-from-grok-bot.md` §9 rows 6 and 7;
  `design/bots/bots.md` §5).
- 2026-10-29 the owner asked to see a bot's subagents while they work:
  "Running 3 subagents" now has a line per child under it (its task,
  waiting or running with its clock or how it ended, the tools it has
  called so far), from frames the bot's stream sends each time one moves,
  until the stored line replaces them (`design/bots/bots.md` §4.7).
- 2026-11-06 the owner asked to see a session's subagents the way the
  terminal's footer lists them: Claude Code's, Codex's and OpenCode's
  subagents now send their own work beside the transcript, and the chat
  hangs each under the call that started it, a row with its task, kind,
  model, clock, tokens and what it is doing, that opens to its work.
  Grok's stay a row with no work under it (`design/sessions/terminal-and-chat.md`,
  "Subagents").
- 2026-10-29 the owner asked for Codex cloud tasks the way Claude Code's
  cloud works, though the research note put Codex cloud last: a Codex row
  under Cloud starts the task from a host with `codex cloud exec`, and the
  host, not the browser extension, reports its status off
  `codex cloud list --json`, since Codex's CLI answers it
  (`design/sessions/cloud-agents.md`, `design/sessions/session-places.md` §7).
- `design/sessions/cloud-agents.md` had a Codex environment named neither for
  the repository's full name nor its bare name be the CLI's refusal, in its
  words (`SESS_009`). On 2026-10-31 starts failed "not found" on
  environments made in ChatGPT Settings → Codex Cloud, which codex-cli
  0.166.0 cannot reach (it resolves only the list `codex cloud` browses).
  That is now `SESS_010`, naming the labels tried and the labels on the
  account's recent tasks, the one non-interactive view codex-cli offers,
  partial; the failed start's pane explains it with a link to Settings →
  Codex Cloud. The place picker does not mark the Codex row for it, since
  a partial list would hide starts that work
  (`design/sessions/cloud-agents.md`, "Environments the CLI cannot reach").
- A bot's watch woke it only on a task's state. On 2026-10-29, from Grok
  Bot's shell watches (`research/lessons-from-grok-bot.md` §9 rows 8 and
  9), it can also wake on a line the terminal prints that matches a
  pattern. The runner matches it on the host and sends only a count, so
  pane text still never reaches Postgres. A bot can also wait up to 120 s
  inside its turn, and read a session's log from the entry its own input
  followed (`design/bots/bot-subscriptions.md` §2,
  `design/bots/bots.md` §4.2).
- Row 10 of `research/lessons-from-grok-bot.md` §9 placed goals in `design/bots/bot-routines.md`
  as a routine the bot sets on itself. On 2026-10-29 they were built
  instead as a goal of their own in `design/bots/bots.md` §4.1. A
  routine's run is a schedule's slot, but a goal goes on when the bot's
  last turn ends. So it is a bounded count of continuation turns, at most
  `design/foundations/api-modules-and-data-model.md`, keyed in the turn queue like a wake, with Stop above the composer.
- `design/bots/bots.md` §7 listed user memory as not built. On 2026-10-29, from Grok
  Bot's memory (`research/lessons-from-grok-bot.md` §9 row 11), a fact
  gained a tier (in the prompt, or looked up with `recall`) and a scope
  (the bot's, or about the person and read by all their bots), on the same
  table (`design/bots/bots.md` §4.1). Project memory stays in §7.
- `design/bots/bots.md` §4.7 listed `ask_user` as a question card with no design. On
  2026-10-29, from Grok Bot's form cards (`research/lessons-from-grok-bot.md`
  §9 row 12), it was built as a card of up to four questions, a card of its
  own beside approvals that is answered or dismissed and never approved,
  with one card of either kind up per bot (`design/bots/bots.md` §3.2).
- Row 14 of `research/lessons-from-grok-bot.md` §9 placed CI findings in
  the review session's result. On 2026-10-29 they were built as a bot's
  tool, `record_ci_findings`, filed on the pull request's head and shown
  with its checks (`design/pull-requests/pull-requests.md`, "CI findings"). A
  review session has no channel back to the control plane yet
  (`review.report` is unbuilt).
- 2026-10-29 the owner asked for bots to be dragged into order on every page
  that shows them. There is still one order, the Employees order, and no
  per-page one: a section's Bots heading now drags its rows too, and a drop
  there moves the bot in Employees (between the same two bots, keeping its
  group when a neighbour is in it), so every heading follows. The bots list
  the API serves is that order (groups by position, then Ungrouped); it had
  been Ungrouped first with groups by id, so a heading's order differed from
  Employees' (`design/bots/bots-in-sections.md`, Decided).
- `design/bots/bot-subscriptions.md` §2 had `queued` and `in_progress`
  never wake a bot, so a delegated task stuck before it began (its host
  offline, its agent at a folder-trust or sign-in prompt) left the bot
  silent until somebody asked. On 2026-10-29 the owner asked for it to
  "monitor a bit what it has done", and chose, over a progress update
  (which Grok Bot, Codex and Claude Code do not send), a silent stall
  check: five minutes after `start_session` or `send_to_session`, a job
  reads the task and wakes the bot once, as `stalled`, only if it never
  started or its agent was never seen working (`design/bots/bot-subscriptions.md` §4.1).
- `design/bots/bots.md` §4.1 (2026-10-29) had a goal end only when the
  bot called `end_goal`, the owner stopped it, a turn of it failed or its 5
  continuations (up to 10) ran out. On 2026-11-02 the owner asked for bots
  to come with basic commands like Claude Code's `/goal`, in the order
  `/goal`, `/usage`, `/loop` or `/schedule`, `/plan`, `/grill-me`. They are
  built-ins, product code with reserved names, not skills. `/goal
  <condition>` sets the goal as the person, and a reviewer on the bot's own
  model judges it after every turn (met, not met, impossible), as Claude
  Code's evaluator does; a person's goal takes up to 20 continuations, a
  bot's 5 unless it asks for up to 20 (`design/bots/bots.md` §4.1, "Built-in commands").
- `design/bots/bot-routines.md` §4 (2026-10-18) had every routine
  save by the bot ask the owner first, except on the Routines tab. On
  2026-11-03 `/schedule <request>` was built (`design/bots/bots.md` §4.1): the bot saves the
  routine the person's command asks for, and that one create raises no
  card, since the command is the consent. Changes, deletes and runs still
  ask.
- `design/bots/bots.md` §4.1 (2026-11-02) planned `/loop` or
  `/schedule` as a routine of the bot's (`design/bots/bot-routines.md`). On 2026-11-03 the owner chose
  `/loop`, and it is its own built-in instead: routines run on a calendar
  and last until deleted, while a loop runs every few minutes (1 minute to
  1 day, or when the bot chooses), belongs to the chat it was typed in and
  expires after 3 days. `/schedule` stays planned as a routine (`design/bots/bots.md` §4.1).
- `design/bots/bots.md` §4.1 (2026-11-02) drew `/usage` as three lines
  of this chat's figures and left the context and plan windows to the
  composer's meter. On 2026-11-03 the owner asked for a card like Claude
  Code's small usage card, and smaller: the command as a bubble, then a
  384px card with the plan's 5-hour and weekly windows as bars, this chat's
  figures in a grid and the tokens' breakdown (`design/bots/bots.md` §4.1).
- 2026-10-31: the owner took the six chat slices drawn from a read of Codex
  and Grok (`research/lessons-from-codex-and-grok-chat.md`); they are listed
  in `design/sessions/chat-protocol.md`.
- `design/bots/bots.md` §5 (2026-10-15) had every no on a Needs input
  card give the bot a turn that tells it, so it always carried on. On
  2026-10-31 the card took Codex's `available_decisions`: the API chooses
  the decisions a card offers (approve, approve for its subject, always
  allow, deny, deny and stop) and accepts only those. *Deny* still gives
  the bot a turn; *Deny and stop* gives it none, writes the decision as a
  line outside any turn, and stops the asking turn if it still runs. Every
  decision is broadcast as `approval_resolved`, so every open tab takes the
  card down at once (`design/bots/bots.md` §5).
- `design/bots/bots.md` §5 (2026-10-15) gave the bot one turn after a
  yes, once the approved call had run, so the chat was silent for the
  call's whole run and the model's first token after it. On 2026-11-02 the
  owner asked for the bot to answer first, as a person does: a yes now
  queues a short "on it" turn at once, the chat shows the call running
  under it, and the report is its own turn after, drawn "Done: …" (`design/bots/bots.md` §5).
- `design/bots/bots.md` §3 had a message written while a bot works
  wait over the composer for the turn after. On 2026-10-31, from Codex's
  `turn/steer`, Enter steers the running turn instead: the turn takes the
  message at its next tool call, and one it never reaches runs as its own
  turn; Alt+Enter still queues it for after
  (`design/sessions/terminal-and-chat.md`, "Steer in the bots chat").
- The bot stream was lossy by design: text published while the browser was
  away was gone, and the console matched what it streamed against stored
  text to avoid drawing it twice. On 2026-10-31 a running turn's unstored
  text is kept beside the channel and sent as a snapshot when the browser
  connects, and the console reconciles by block and sequence number, the
  stored message being the authority (`design/bots/bots.md` §2,
  `design/sessions/chat-protocol.md` slice 2).
- `design/bots/bots.md` §7 listed slash commands among what bots did not have yet. On
  2026-10-31 the owner asked how OpenClaw and Grok Bot support skills
  (`research/lessons-from-openclaw-and-grok-bot-skills.md`) and for slash
  commands; they were built as a bot's skills: one row each, listed by name
  and description in every prompt and read with `use_skill` when used,
  saved by the bot with `save_skill` or by hand in Settings → Skills, and
  run by the person as `/<name>` (`design/bots/bots.md` §4.1, Skills).
- `design/channels/channels.md` placed WhatsApp third among the channels, after
  email and contacts, and as a channel (people write to a bot). On
  2026-10-30 the owner asked for it first, the way OpenClaw does it, so that
  bots can see and talk with people: it was built as a connector in mail's
  shape on the channels note's runner transport, and the control plane now
  keeps the messages a linked number sees for 90 days
  (`design/channels/whatsapp.md`). The channel comes after, on the same device.
- Codex cloud sessions named their environment by guessing its label from
  the repository (`design/sessions/cloud-agents.md`, "Codex is built"). On
  2026-10-31 a session failed on an environment labelled otherwise, and
  the owner asked to improve environment management: the host now lists
  the ChatGPT account's environments and starts the task in the one linked
  to the repository, and New session has an Environment chip to pick
  another, kept with the session's launch (`design/sessions/cloud-agents.md`,
  "Which Codex environment"). To list them the host reads the Codex CLI's
  sign-in, which "Environments the CLI cannot reach", decided the same day,
  had ruled out; which holds is open, for the owner.
- `design/sessions/cloud-agents.md` started Codex cloud sessions with
  `codex cloud exec`, which reaches only the environments ChatGPT now calls
  Codex Cloud (Legacy). On 2026-11-12, for issue 835, the owner asked for no
  legacy: the runner now starts and follows a thread on Codex's current
  cloud service itself, with the host's ChatGPT sign-in, in Codex's default
  environment with the repository or an environment id pasted from ChatGPT
  Settings; the host no longer lists legacy environments
  (`design/sessions/cloud-agents.md`, "On Codex's current cloud"). It reads the
  CLI's token to do so, which "Environments the CLI cannot reach" had ruled
  out.
- `design/channels/mail.md` §3.5 kept `trash_mail` asking every time, Full
  access included, with no Allow and no "always" on its card. On
  2026-11-02 the owner, cleaning a mailbox a batch of 25 at a time, asked
  that it can run on its own once they grant it: it still asks under every
  preset until then, and Always allow on its card or Allow in Settings
  makes it standing. Sends (§3.4) still ask every time and cannot be
  allowed.
- `design/sessions/terminal-and-chat.md` opened a session on Terminal, with
  Chat a tab beside it (only a pull request's review session opened on
  Chat). On 2026-11-02 the owner made Chat the default view of every
  session, a member's and a guest's: the terminal shows until the
  transcript arrives and stays the view for an agent with none, and the
  Terminal tab is still there to type into the PTY. On 2026-11-04 the owner
  put Terminal back as the default: the chat waits for the host to resend
  the whole transcript every time a pane mounts, moving between sessions
  too, while the terminal draws at once from the grid the tab kept, so
  opening on Chat meant waiting on a session that was already on screen.
  Chat stays a press away. A pull request's review session opens on
  Terminal too, as `0.2-pull-requests.md` says its tab does.
- `design/sessions/terminal-and-chat.md` sent a session's whole transcript,
  from its first line, on every attach (`reset` and the history). On
  2026-11-04 a Claude Code session's attach sends its last 40 turns
  instead, with `before`, the offset they start at, and the console asks
  for the 40 before that (`chat.older`, `attachment.chat.older`) as the
  reader scrolls to the top: a long conversation was megabytes read,
  sent and parsed to draw its end.
- `research/lessons-from-herdr.md` said herdr's agents do not survive a restart and took its screen
  manifests as the model for agent state. herdr-core, its successor, keeps
  programs alive across its own restarts and takes status only from the
  program (OSC 7501), which Claude Code speaks once the terminal answers
  its probe; tmux does not. On 2026-11-02 the agent's own report became the
  first source of a session's state, above the screen manifests, through
  the runner's `runner pty` wrapper (`research/lessons-from-herdr.md` §4,
  `design/runner/runner.md` §9).
- `design/runner/runner.md` §5 and §12 said a reboot leaves every session
  stopped until someone presses Restart. On 2026-11-02 a session marked
  kept (`runner sessions keep`) is restarted on its own after a reboot,
  reopening its conversation; the rest still wait for Restart.
- `design/clients/mcp-cli-and-agent.md` placed delegation (`spawn_task`,
  `wait_task`, `send_message`) behind an MCP server in the 0.6 slice. On
  2026-11-02 the host-side half landed in the runner instead, ported from
  herdr-core: an agent in a session starts, tells and waits on child
  sessions with `runner sessions run|send|wait|report` (`runner --skill`).
  The control-plane half, a child the console lists, is still 0.6's.
- `design/sessions/chat-protocol.md` kept the agent's transcript file the
  one source of the session chat, and `0.7-terminal-and-chat.md` named a
  second file reader as how another agent joins. OpenCode keeps no such
  file: its conversations are in a database whose tables move between its
  versions. On 2026-11-02 OpenCode sessions got the chat by another source:
  the runner launches OpenCode serving its own API on a loopback port with
  a password of the session's, and follows the conversation through that
  API, writing each finished part as a line in the transcript shape the
  console already reads. Claude Code still reads its file.
- `design/bots/bots.md` §4.1 stopped a goal when any turn of it
  failed, since a failure would only fail again. A turn stopped at the
  4-minute limit for one turn is the exception, decided on 2026-11-02 after
  a mail-cleaning goal stopped at its first long turn: the goal is the way
  past that limit, so that turn is reviewed and the next continuation goes
  on, told to take a smaller step.
- `design/console/screens.md` listed Claude Code's models as the newest
  of each line, Haiku 4.5 among them. On 2026-11-02 the owner asked for
  the list Claude's own picker shows: Opus 5.5, Fable 5.1, Sonnet 5.5 and
  Haiku 5.5, then Haiku 4.5, Sonnet 5, Opus 5, Fable 5, Opus 4.8, 4.7, 4.6
  and Sonnet 4.6 behind "More models" — the catalog's `legacy` models.
- `design/console/inbox.md` built the Inbox only from what the system
  already knew, with no way for an agent to post into it. Since 2026-11-02
  an agent in a session can: `runner sessions notify "line"` keeps the line
  on its session, and the Inbox lists it until it is marked done
  (`design/sessions/agent-tools.md` §2). Since 2026-11-03 a bot can too, with
  its `notify` tool: its latest line is a `botNotice` item, and the Type
  facet's "Bot approvals" is "Bots" (§5).
- `design/sessions/agent-tools.md` §1 kept a shared file between the host and
  the browser attached to the session's chat; the control plane never
  heard of it. Since 2026-11-03 the runner also logs `file.shared` with
  the file's metadata (never its path or bytes), the session keeps the
  last 20, and a bot lists them and shows an image's preview, asked of
  the host over the link (`design/sessions/agent-tools.md` §7).
- `design/bots/bot-subscriptions.md` §1 had every wake re-read what it
  follows as the bot's owner and wake for what holds now, and §7 planned
  pull requests from the pull-requests module's webhooks. Built on
  2026-11-03, a bot following a pull request (`watch_pull_request`) is woken
  by the inbound-events hub's GitHub events instead, and its wake is the
  event's metadata alone, never a re-read: the pull request is GitHub's, not
  ours to re-read on every event. A close without a merge makes no event
  yet, so only a merge ends it (`design/bots/bot-subscriptions.md` §7.1, `design/sessions/agent-tools.md` §6).
- `design/bots/bot-subscriptions.md` §3 ended every subscription at
  20 wakes. On 2026-11-14 a bot following a project or a milestone
  (`watch_project`, `watch_milestone`) has no wake limit: it follows the
  plan for as long as it is worked on. What bounds it instead is that a
  change the bot made itself never wakes it (`design/bots/bot-subscriptions.md` §7.2).
- `design/bots/bots.md` treated text from tools as information, not
  instructions, and left every tool to the turn that reads it. On
  2026-11-03 a pull request watch made that text a stranger's comment
  starting an unattended turn, and Codex's review asked for narrower tools
  on such turns. The owner chose full autonomy instead: those turns keep
  every tool, and the prompt carries the defence, each GitHub author named
  as a collaborator or as outside the repository and a rule against putting
  private information where outside text points (`design/bots/bot-subscriptions.md` §7.1).
- `design/bots/bots.md` (2026-10-21) told a bot that a session was
  "the expected way, not a last resort" for code work, so bots opened one
  for questions the web could answer. On 2026-11-05 the owner asked for
  research first: a bot answers with its own tools, web search and
  `web_fetch` when it can, and starts a session only for work that needs a
  shell or a checkout, or when asked.
- `design/sessions/cloud-agents.md` had a cloud session followed up only at its
  vendor (`SESSIONS_039` for Cursor's). Since 2026-11-05 a Cursor session
  takes a follow-up through Oppenheimer as a new run of its agent, on the
  launcher's key and only once its last run ended; Claude Code's and
  Codex's still take none here ("Follow-ups to a cloud agent").
- `read_session` read a session's log and never its agent's conversation,
  which reached only a browser attached to the chat. Since 2026-11-05 a
  bot, `opp` and MCP read it a page at a time off the host, redacted, with
  a status that says how complete each page is; a cloud session's is
  unsupported, with its vendor's link (`design/sessions/agent-tools.md` §8).
- `design/sessions/agent-tools.md` §2's notice reached the Inbox only. Since
  2026-11-05 it also wakes every bot that follows the session, once per
  notice (§9).
- `design/bots/bots.md` §2 sent a turn the newest messages that fit
  its history budget, and the OpenAI engine named no conversation to the
  provider. On 2026-11-03, after `/usage` showed a bot on GPT and Grok at a
  1% cache hit rate, each request carries the bot's id as its
  `prompt_cache_key`, and the history loses its oldest messages a block of
  about 6,000 tokens at a time, so each turn's request starts as the last
  one's did.
- `design/bots/bots.md` §4.3 listed `create_project` and
  `update_project` as asking first. On 2026-11-03 (issue #647) they were
  built to run under Approve for me like the task writes, since a project is
  metadata and an edit can be put back; `archive_project`, which cannot be
  undone, asks under every preset, one call at a time. `move_session` was
  added, and the workspace stream gained `project.changed`.
- `design/foundations/api-modules-and-data-model.md` kept an archived project
  for ever with no way back ("there is no un-archive"). On 2026-11-03 the
  owner asked for restore: `POST /projects/{id}/restore` and the bot's
  `restore_project` bring the same row back with its slug, so a slug is
  still never reissued. The automations its archive paused stay paused.
- `design/console/inbox.md` §1 ordered the Inbox most blocked first:
  approvals and waiting sessions oldest wait first, then requested
  reviews, ready merges and failed runs. On 2026-11-03 the owner asked for
  the most recent first, so the list is newest first across every kind,
  Low items still last; the order is held by the consumer's
  `composeInbox` test, no longer by the fleet stress suite.
- `design/console/inbox.md` §1 listed pull requests for you (a review
  asked of you, yours ready to merge) in the Inbox. On 2026-11-10 the
  owner asked to stop: agents open pull requests under the owner's account,
  so each one waited there as theirs to merge. They are off by default
  and come back with Show pull requests in the Inbox's filter menu, kept
  on the device (the note's "Pull requests are opt-in").
- `design/clients/mcp-cli-and-agent.md` asked whether the CLI is a new app
  or `runner` grows user commands, and noted the starter's CLI and MCP apps
  were pruned. On 2026-11-02 both came back as their own apps, `apps/cli`
  (`opp`) and `apps/mcp`, clients of the API on scoped tokens: they reach
  automations, bots and tasks, which are not the runner's to forward. The
  runner keeps the same-host verbs.
- `design/sessions/cloud-agents.md` left bringing a Claude Code cloud session
  back as a command to copy, with no button that opens a worktree session.
  On 2026-11-03 the owner asked to pick the host from the session's pane:
  *Continue on a host* starts a worktree session there whose agent runs
  `claude --teleport <id>` (`teleport` on the create, runner capability
  `session.teleport`). Codex's `codex apply` stays a command.
- `design/channels/mail.md` §5's build log (2026-10-29) had an account start
  from the moment a routine *first* watched it, so a mark kept through a
  pause or a revoked grant replayed the gap's mail as new. On 2026-11-04 an
  account the poll does not read loses its mark and starts again from now;
  mail older than two days, spam, trash and chats never wake a routine, an
  any-mail trigger takes only the inbox, and rate-limited runs are one chat
  line a routine an hour.
- `design/runner/runner-install-and-update.md` §2 said a
  quarantine-stripped bare binary was all macOS needed, with no
  notarization. It ran, but each release was a new program to macOS (an
  ad-hoc signature in a new file per version), so every Mac asked for its
  permissions again after every update. On 2026-11-04 the runner became a
  Developer ID signed, notarized `OppenheimerRunner.app` at one fixed path
  on macOS, swapped in place by updates (`design/runner/runner-install-and-update.md` §2, §5).
- `design/console/screens.md` had the Sessions sidebar make projects (a
  plus in its head) and edit them (a settings glyph on each project's
  header). On 2026-11-05 the owner moved project management to Plan: a
  **Projects** view in Plan's sidebar (`/plan/projects`) lists the
  workspace's projects with New project and each one's settings, and the
  Sessions sidebar keeps only New session here on a project's header.
  New session's project chip still ends in New project….
- The 2026-11-05 line above left the Sessions sidebar no way to make a
  project. On 2026-11-07 the owner asked for one back, in the filter menu:
  the Project facet's list ends in **New project…**, opening the project
  dialog (`design/console/screens.md`). Editing projects stays in Plan.
- `design/plan/plan-product.md` drew Plan's board as Later, To do, In
  progress and Done. On 2026-11-05 the owner dropped **Later** and added
  **In review** between In progress and Done, for finished work waiting to
  be looked at. Tasks that were in Later moved to the end of To do
  (migration `ReplaceLaterWithReviewColumn`); attaching a session still
  moves only a task in To do to In progress.
- `design/bots/bots.md` §4.1 (2026-10-29) kept a bot's facts as
  `profile` by default, the newest 60 in every prompt, `log` facts only
  through `recall`, and refused a save past 200. Bots saved almost nothing
  after their first chat. On 2026-11-06, after a read of Grok Bot 0.79.2
  (`research/lessons-from-grok-bot.md` §10), the owner took its shape: a
  bot's save is `log` by default, the system prompt carries the newest
  profile facts by characters (4,000) and the turn context the newest log
  entries (2,000, dated), so a save leaves the prompt cache warm, the turn's
  rules tell it to save what it learns without asking, and a full memory
  of 500 drops its oldest log fact instead of refusing.
- `design/bots/bot-routines.md` §6 (2026-10-16) said a bot gets a
  heartbeat only when asked for one in chat, through `update_routine`. On
  2026-11-06 the owner asked for bots to be proactive by default, the way
  OpenClaw's are: a bot is now given a **Heartbeat** routine as soon as it
  has a job (its `INSTRUCTIONS.md` first written), hourly at a minute
  spread by its id, saved as its owner within the scopes of the credential
  that wrote the job, which the owner pauses or deletes like any routine.
  A beat with nothing to say calls `nothing_to_report`, offered only on
  turns nobody is waiting on. Bots that had a job before get none until
  asked (`design/bots/bot-routines.md` §6, "Decided").
- `design/bots/bot-routines.md` §6 (2026-10-18) designed the routines'
  spend guard as a nudge card, then a pause with a card to resume, and a
  per-bot "don't ask again". On 2026-11-07 the owner asked for it to work
  like an agent that stops watching a pull request: it stops on its own and
  comes back when the person does. Built that way: after 3 routine reports
  the owner has not seen, or 72 h away from the bot's chat, every routine
  of the bot pauses as `unattended` with one Inbox line, and the owner's
  next visit to the chat (or message, or decided card) resumes them. No
  cards; the thresholds are workspace automation settings, and a per-bot
  "Pause while you're away" switch turns it off (`design/bots/bot-routines.md` §6, "Changed
  2026-11-07").
- `design/bots/bots.md` §4.1 (2026-10-29) left what a bot knows about
  its owner spread across their bots: each `person` fact was edited on the
  bot that learned it, read only on the others, and the owner had no place
  of their own. On 2026-11-07 the owner asked for one page, the way
  Claude's memory works: Settings → Memory, at the account, holds an
  *About you* text the owner writes (table `person_memory`, migration
  `AddPersonMemory`), in every bot's system prompt and never written by a
  bot, and lists every `person` fact their bots learned, each still the row
  of the bot that keeps it and changed there.
- `design/sessions/cloud-agents.md` ("Follow-ups to a cloud agent") said a
  Claude Code cloud session's conversation is not ours to read, so the
  console only linked to claude.ai. On 2026-11-07 the owner asked for its
  chat in the console: two hooks in the session's repository send its
  transcript to the API and collect replies typed in the console ("The chat
  of a cloud session"; `research/spikes/cloud-chat-bridge/`).
- `design/bots/bots.md` §7 (2026-10-14) made a bot's avatar its
  initials on one of eight colours. On 2026-11-07 the owner asked for
  better avatars: each bot now has a drawn face, a hatted face in its
  colour cut out like a sticker, generated from its id. The same day the
  product's mark became a white fedora on an ink tile (favicons, the
  extension, `BrandMark`, the console rail's top as a link home, beside the
  name on sign-in and the public pages; the console's sidebar header is the
  name alone), replacing the starter's asterisk, the rail's "O" and the
  three-part hat favicon. A bot's owner can also pick its face in Profile
  (hat, eyes, mouth).
- `design/bots/bots.md` §1 had a bot report a failed session and stop
  ("do not start it again unless the person asked you to retry such
  failures"). On 2026-11-08 the owner asked for bots as proactive as
  OpenClaw's: a bot whose session failed on the default host because
  Claude Code there was not signed in reported it with three other hosts
  online. A failed step now sends the bot to the next reasonable route
  first (another online host, another source, another approach), and when
  a session it started on a host it chose fails in a way that looks like
  the host's, it offers to run its task on another online host and starts
  it on the person's yes. A host the person named
  is never overridden, a watched session or a task that fails on its own
  merits is still reported, not retried, and a person's "no" is never
  routed around.
- `design/bots/bots.md` §2 (2026-10-29) told a bot to report only what
  a tool confirmed, which left the checking to the bot's judgement. On
  2026-11-07 a bot started a cloud session that could not start and said
  so only when asked, and the owner asked bots to always check. The prompt
  now has one section, "Check before you report": an action's tool answer
  is read, then read back where a tool can, a failure is said first and
  unasked, and a coding agent's report is a claim checked against its
  evidence.
- `design/bots/bots.md` §4.2 (2026-10-30) left `start_cloud_session`
  unwatched, since a cloud session is followed at its vendor, and §2's
  closed list quoted each tool's first sentence. On 2026-11-07, after a
  review of every prompt, a cloud or review session is watched like any
  other (a failed cloud start had gone unreported), and the list names the
  tools by area: quoting them made it 62% of the system prompt.
- `design/bots/bots.md` §2 (2026-10-15) bounded a turn by 20 round trips
  and 4 minutes but failed it only past the time; one that used its steps
  ended completed, with nothing said. On 2026-11-08 it fails with
  `step_limit`, saying so, and goals and loops go on past it as past the
  time limit (`TURN_LIMIT_FAILURES`).
- `design/bots/bots.md` §2 (2026-10-15) folded a bot's chat into its
  summary past 1.5 times the history budget, while the history dropped old
  messages at the budget, so up to about 12,000 tokens were in neither. On
  2026-11-08 the fold starts below the budget, with room for the longest
  summary and the notes on earlier images (`BOT_SUMMARY_TRIGGER_TOKENS`).
- `design/plan/plan-calendar.md` (2026-10-13) drew the calendar as a
  month only and asked whether a week view came before Google
  write-back. On 2026-11-08, after that day's `Tasks` frame, it opens on
  Day, with Week and Month beside it, a task due at a time standing on
  the hours at that time, and Plan gains To do, one day's tasks (§6).
- `design/bots/bots.md` §2 (2026-10-15) left a turn's tool calls out of
  the history, as the bot's own working, so a later turn knew what its
  tools did only from what it had said. On 2026-11-08 they come back as a
  short record from Oppenheimer, fenced as data and bounded per call and
  per turn (`activityText`), and the summary and the goal reviewer read the
  same record.
- `design/bots/bots.md` §2 (2026-10-29) told a bot how full its context
  was only against a known window, so a bot on the OpenAI engines, which
  report none, was never told. On 2026-11-08 it is told its tokens, and
  asked for narrow reads from `BOT_CONTEXT_TIGHT_TOKENS`; the note no
  longer says every engine compacts on its own.
- `design/bots/bots.md` (2026-10-15) gave bots no shell at all: code
  work and scripts went to a coding agent in a session. On 2026-11-07 the
  owner asked for bots that run scripts themselves, without a sandbox per
  bot: `run_command` runs one program on a paired host, through its runner,
  only as that host's own `runner exec` policy allows, which is off until
  the person on the host turns it on.
- The Simulator (2026-10-26) offered a session a device only when the host
  named them in `RUNNER_DEVICES` and pointed the runner at Argent's
  binary and tool-server, so a host installed the ordinary way offered
  none and every session's Simulator tab said "No device". On 2026-11-08
  an unset `RUNNER_DEVICES` offers the simulators and emulators running
  when a session asks (simctl's booted ones, adb's emulators), and the
  runner finds Argent's `simulator-server` beside the `argent` on its
  PATH and the tool-server Argent has running in `~/.argent`. Naming
  devices still works; `off` offers none.
- `design/bots/bots.md` §2 said a bot "delegates a complete task and
  never runs a terminal". On 2026-11-08 the owner asked for bots that drive
  bash and ssh themselves: `open_terminal`, `type_in_terminal` and
  `read_terminal` type into a blank-terminal session and read its screen,
  only on a host whose `runner exec` mode is `full`. A coding agent is still
  given a task, never typed at.
- `design/bots/bots.md` §2 said the engines' computer tools are off and
  `research/lessons-from-grok-bot.md` left computer use out. On 2026-11-09
  the owner asked that a bot can use a computer on a host remotely:
  `use_computer` looks at a host's screen and uses its mouse and keyboard
  through the runner, on a Mac's own desktop or a Linux X display (a virtual
  one where there is none), only after `runner computer on` on that host.
  Nothing runs on the control plane, which is what §2 was protecting.
- `design/bots/bots.md` gave a bot the web through fetching a public
  page only. On 2026-11-11 the owner asked for browser use beside computer
  use: `use_browser` drives a browser of the bot's own on a host through the
  runner, reading a page as elements with refs and acting on a ref, only
  after `runner browser on` on that host. Fetching stays for a public page a
  bot only reads.
- `design/bots/bots.md` §4.1 (2026-10-29) let a bot file a fact as
  "about the person (their name, their role, their preferences)", read by
  all their bots. Bots filed their job there: Facturas read another bot's
  XRP Mobile project and pull request notification setting. On 2026-11-08
  the owner asked for two memories made plain, a general one and one per
  bot: `remember` takes `memory: 'yours' | 'general'`, the prompt names
  *Your memory* and *General memory*, and general takes only what a bot
  with a completely different job would need (`scripts/evals/bot-memory`).
- `design/runner/runner.md` §5 said a base that is not a branch on the
  remote fails the create. On 2026-11-08 a project on an empty GitHub
  repository could not start its first session for that reason, so an
  empty repository (no ref at all) is the exception: the create pushes an
  empty `Initial commit` to the base and cuts the session from it. A
  prepare leaves it empty; a repository with other branches still fails.
- `design/bots/bots.md` §2 bounded a bot's turn at 20 model round
  trips and 4 minutes, and §4.1 a goal at 20 continuations with a reviewer
  after each turn. On 2026-11-09 the owner asked for tasks that run for
  hours: Codex, Grok Bot and OpenClaw cap neither
  (`research/lessons-from-long-running-agents.md`). A turn now runs until
  the model answers, compacting mid-turn on every engine, stopped only by
  a silent model or the loop guard; a goal has no limit, the bot says when
  it is done and the reviewer checks that claim, and a goal that goes
  wrong pauses for the owner to resume instead of ending.
- `design/bots/bots.md` §4.1 paused a goal on a provider's usage limit
  for the owner to resume. On 2026-11-09, where the provider says when the
  limit ends, the goal waits for that time and goes on by itself; it pauses
  only when no time is known.
- `design/foundations/api-implementation-plan.md` (GitHub slice) had the
  webhook read `request.rawBody`, the copy Better Auth's app-wide JSON
  parser kept, so it needed no bootstrap change. That parser's 100 kB
  default refused ordinary `push` and `pull_request` deliveries with a 500
  (Sentry OPPENHEIMER-API-2, 2026-11-09). The webhook now reads its own body
  raw, up to GitHub's documented 25 MB cap, ahead of the app-wide parsers;
  a larger body is a 413, and the `rawBody` copy is gone.
- `design/plan/plan-product.md` §1 (2026-11-05) listed Plan's Projects
  as a row per project with its settings. On 2026-11-08, following that
  day's `Tasks` artboards, each project is a card (its repositories, and
  Needs input, Running or Idle from its sessions) that opens the project's
  page, `/plan/projects/<id>`: its milestones, the tasks waiting on a
  person, the ones in progress, and Settings. The artboard's Chat and Stats
  tabs on that page are not built: there is no per-project agent or
  per-project statistics yet.
- The 2026-11-08 line above left the project page's Stats unbuilt, saying
  there were no per-project statistics; `GET /plan/stats?projectId=`
  (`design/plan/plan-milestones-stats-accounts.md` §4) had them. On
  2026-11-09 the owner asked for it: the page switches between Overview and
  Stats, which reads that endpoint over a period. Pull requests stay off it
  until the endpoint carries them (`design/plan/plan-milestones-stats-accounts.md`, decided 4).
- `design/bots/bots.md` (2026-11-08) made `recap` something the person
  asks for: `/recap` in a bot's chat, "recall" in a session. On 2026-11-09
  the owner asked for it at the end of every finished task as well: a bot's
  wake for a finished session ends with a recap of it, a session's agent
  ends each task it finishes with one, and so do agents working in this
  repository (the `recap` skill).
- `design/plan/plan-tasks-and-goals.md` gave a task no priority. On
  2026-11-17 the owner asked for a few levels after looking at Linear and
  ClickUp: a task has an optional priority, Urgent, High, Medium or Low,
  drawn with Linear's icons (the "!" square for Urgent), that never
  reorders a column (§9, "Priority").
- `design/console/inbox.md` gathered what needs the person from the
  sessions, bots, pull requests, runs and reports, and a task an agent made
  went straight onto the board with nothing to say so. On 2026-11-12 the
  owner asked that such a task wait in the Inbox for him to triage: a task
  now says who made it (`origin`) and when its person took it up
  (`triagedAt`), and waits in the Inbox until he gives it a TODO day, starts
  or links a session on it, or dismisses it (`design/console/inbox.md`, "Tasks an agent made").
- `design/plan/plan-calendar.md` §6 (2026-11-08) had To do list a
  day's tasks by their due date. On 2026-11-09 the owner asked for it to be
  what they mean to work on: a task has a focus date apart from its due
  date, To do lists what is put on the day and what is due on it, keeps
  unfinished work from earlier days until it is done, and opens a task's
  dialog on To do rather than on the board (§6, "Changed on 2026-11-09").
- `design/plan/plan-calendar.md` §6 (2026-11-09) listed every task on
  To do's day the same way, whatever its agents were doing, and "To do"
  named the view, the board's first column and the dialog's day field. On
  2026-11-12 the owner asked for To do to know about agents: a task an
  agent is working on moves to a "With agents" section under the list and
  out of the counts, the others with sessions are marked (waiting on you,
  failed, ready to review, agent stopped), a row's Move puts it on another
  TODO day, and the names became TODO, Not started and TODO day, labels
  only (§6, "Changed on 2026-11-12").
- `design/channels/channels.md` §5 and §6, `design/channels/customers-and-routes.md`
  §5 and `design/channels/telegram.md` §2 and §3 changed on 2026-11-09, when the
  owner's `/start` went unanswered: the decision is
  `design/channels/answering-on-telegram-and-whatsapp.md`.
- `design/channels/answering-on-telegram-and-whatsapp.md` §1 (2026-11-09) had the
  spare WhatsApp number send your personal number a code you send back from
  it. On 2026-11-09, building slice 3, the code became one you enter in
  Settings → WhatsApp instead: sent back from the named number, a stranger
  who owns a mistyped number would receive it and become your line. A bot's
  reply to your own message there counts only against the host's send
  budget, not the 100 bot sends a day (`design/channels/whatsapp.md` §4).
- `design/console/inbox.md` said, from 2026-10-25, that the Inbox stores
  nothing but your marks and that no agent posts into it. On 2026-11-09 the
  owner asked for the unattended agents to send him problems with images
  and to answer them only in the Inbox: a report is now stored
  (`inbox_report`, up to four pictures), sent by anything holding a token
  with `inbox-reports:write`, answered from its card, and read back by the
  agent that sent it (`design/console/inbox.md`, "Reports").
- `design/console/screens.md` listed Fable 5.1 among Claude Code's four
  current models. On 2026-11-09 the owner asked for Fable 5.2 in new
  sessions and in bots: it takes Fable 5.1's place, and Fable 5.1 heads
  "More models", since Claude still serves it. OpenCode's `anthropic/` row
  moves to Fable 5.2 as well, with Fable 5.1 behind its "More models".
- `design/console/inbox.md`, "As built", had Plan open on its Inbox. On
  2026-11-09 the owner asked that Plan open on the view dragged to the top
  of its sidebar: the rail and the console's landing go through
  `/plan/open`, which redirects there (the Inbox until another is dragged
  above it).
- `design/bots/bots.md` §4.1 (2026-10-31) had a bot save a skill only
  when the person asked. On 2026-11-09, from Hermes Agent's learning loop,
  a bot may save one on its own after hard work likely to come again (at
  most one a turn, never anything private), a turn someone waits on that
  has run 8 tool calls with no skill used or saved reminds it once, and
  `patch_skill` fixes one passage of a skill. Either tool changes a skill
  the person wrote last only when they asked, and neither touches the
  skills Oppenheimer gives every bot.
- `design/bots/bots.md` §4.1 (2026-11-09) reminded a bot after 8 tool
  calls, in a line it was never told about, and `use_skill` did not say
  who wrote a skill. On 2026-11-10 the skills paragraph announces the
  reminder (Oppenheimer's own `<oppenheimer_reminder>` line at the end of
  a tool's result, which a tool's output cannot forge), the reminder comes
  after 6 calls, work the person says comes back is reason enough to save,
  and `use_skill` says whether the bot or the person wrote the skill last.
- `design/bots/bots.md` §4.2 (2026-10-27) had a bot find a session only
  by listing them, newest first, and read one it already had the id of. On
  2026-11-09, from Hermes Agent's session search, a bot searches every
  session of the workspace, on any host and closed ones included, for words
  in its name and log (`search_sessions`); the agents' transcripts on the
  hosts are not searched. The `recap` skill searches its topic the same way.
- `design/bots/bots.md` drew a turn's compaction as a quiet line among
  its calls, the trace at the reply's 15px in muted ink, and the live
  line's orb as `composing`. On 2026-11-09 the owner asked to stop seeing
  compactions, for quieter tool calls and for the solving and searching
  orbs: the chat draws no compaction (the export keeps it), the trace is
  13px in subtle ink, and the orb solves, or searches while the running
  call only looks around (`design/bots/bots.md` §2 and §3).
- `design/plan/plan-product.md` §4 had Start session always start from
  one of the project's repositories. On 2026-11-09 the owner asked to start
  one with only a host: the Repository chip offers No repository, which on
  a host opens the session in the host's home folder.
- `design/bots/bot-subscriptions.md` gave a task a bot hands off one
  stall check and "no progress update", and its prompt told a bot asked to
  monitor that "checking now adds nothing". On 2026-11-10 the owner had to
  tell Facturas "you should be babysitting this" while two of its agents sat
  idle: a bot now looks at a task still running every ten minutes after the
  first check, up to an hour, staying quiet when it is on track, and checks
  at once when asked (§4.2).
- `design/bots/bots.md` §4.2 had `start_session` launch every session
  at `auto` on the host's default model, decided 2026-10-18. On 2026-11-10
  a bot told the owner it could not start a session on Opus 5.5: the tool
  now takes everything the composer offers (model by id or name, effort,
  permission, base branch), refuses what the agent does not take with what
  it does, and names each choice on the card. `auto` stays the default,
  and a session at full access is approved on its own card, every time.
  An eval holds it (`scripts/evals/bot-session-launch/`).
- `design/pull-requests/pull-requests.md` ("The screens as built", 2026-10-13)
  left a pull request with no generated summary until the chat came, and
  the queue as a table. On 2026-11-09 the owner asked for the queue one pull
  request at a time, summarized and with its pictures, the next one coming
  up after each action: the **review deck** (`/pulls/review`, the same note,
  "The review deck"), whose card leads with a brief of the head commit that
  the deployment's model writes, or the description gives when there is no
  model. The queue, the description page and Analytics are unchanged.
- `research/lessons-from-grok-bot.md` §3 left "VNC inside the box for
  computer use" for later. On 2026-11-09 the owner asked to watch and click
  the machine an agent runs on: a host's own desktop streams to the console
  through the screen-sharing server on its loopback, shared by its owner
  with `runner desktop on` (`research/device-streaming.md`, "A host's
  desktop"; the note's §11 is the read that led to it).
- `design/bots/bot-routines.md` §6 built the routines' spend guard on
  2026-11-07: a bot's routines paused after 3 reports its owner had not seen,
  or 72 h away from its chat. On 2026-11-10 the owner asked for it to go: a
  half-hourly Sentry triage that reports "no new events" paused within hours,
  and OpenClaw, whose heartbeat the note follows, has no such guard. Removed
  whole (the pause, the per-bot switch, the workspace thresholds, the Inbox
  line, `POST /bots/:id/seen`); the migration resumes what it had paused.
  Routines run until paused; the run budget, the overlap guard and quiet
  turns bound the cost (`design/bots/bot-routines.md` §6, "Removed 2026-11-10").
- `design/bots/bot-routines.md` §6 gave every bot with a job an hourly
  Heartbeat (2026-11-06). On 2026-11-15 the owner found it eating their
  tokens: a model turn an hour, all day, on each bot. No bot is given one by
  default any more; the migration moved every default Heartbeat to twice a
  day (09:00 and 18:00 in the zone its owner last wrote from, UTC when
  unknown) and paused it, so the owner turns it on and changes its times
  like any routine. A scheduled beat with nothing new in the bot's chat
  since the last one (another routine's or a loop's turn does not count) is
  skipped as `idle` without a model turn; Run now always runs (`design/bots/bot-routines.md` §6,
  "Changed 2026-11-15").
- `design/console/screens.md` left plain **Ctrl+V** to the program off
  the Mac, pasting only on Ctrl+Shift+V. On 2026-11-10 the owner pasted a
  screenshot into the terminal with Ctrl+V and Claude Code, reading the
  host's clipboard, said "No image found in clipboard". Ctrl+V now pastes
  off the Mac too, as ⌘V does on it, so a pasted image is uploaded to the
  host; a program that wanted a literal ^V no longer gets one from it.
- `design/bots/bot-subscriptions.md` §4.2 looked in only on a task a bot
  handed off itself (`start_session`, `send_to_session`). On 2026-11-10,
  the same evening, Facturas told the owner it would check a session once
  it pushed and was never woken: it had only read that session. A task a
  bot unblocks with `answer_session` is now followed like one it handed
  off, a running task it `watch_session`s gets the same looks,
  `check_in_minutes` adds one at a time the bot names, and its prompt says
  never to promise to come back to something nothing will wake it for.
- `design/bots/bot-routines.md` §4 drew every routine activity as a line in its bot's chat: a
  "Routine · *name*" divider over each run, and one for each save, change,
  pause and delete. On 2026-11-10 the owner read a bot's chat as an
  automation's log ("I'll refresh the queue, review evidence…" under a
  "Routine · Automerge clean PRs" line). The chat now shows a routine only
  when it needs the owner (a run that did not happen, a pause they did not
  make), a run's turn reads as the bot writing to you, and the prompt has
  the bot write as someone on the team in every turn.
- `design/sessions/terminal-and-chat.md` ("Data reads as data") opened a
  reply's JSON block as a tree, Tree / Raw on its band. On 2026-11-11 the
  owner asked for the text first: the block opens on Raw, Raw / Tree on its
  band, the tree one click away. A tool result's JSON still reads as a tree.
- `design/console/screens.md` held the sidebar's sessions and projects
  still while a filter or the search hid some of them, since a drop would
  lose the hidden ones' places. On 2026-11-11 the owner tried to reorder
  sessions with a repository filter on and could not. They drag now,
  filtered or not: the drop is merged into the whole list's order, so a
  hidden row keeps its place among the ones it was drawn with.
- `design/console/screens.md`'s sidebar filter menu held its picks for
  the visit only: a reload came back unfiltered. On 2026-11-11 the owner
  asked for them to stick, as Plan's do (`design/plan/plan-product.md`, "Filters
  stick"): the facets and the sort are kept on the device, not the
  account, since a filter is the reader's view; a remembered pick the menu
  no longer offers reads as all and is forgotten.
- `design/automations/automations.md`'s editor prefilled a new automation
  with a project (the one it was opened for, else the first) and all of
  that project's repositories, and picking a project picked all of its
  repositories. On 2026-11-11 the owner asked for no default repositories
  and no default project: a new automation starts with neither unless it
  was opened for a project, and picking a project picks no repository.
- `design/bots/bot-routines.md` (§7) listed bot routines on
  `/automations` in a second table under the automations. On 2026-11-11
  the owner asked for them in tabs: the overview reads Automations · Bot
  routines · Runs, the routines at `/automations/routines`.
- `design/bots/bot-routines.md` drew every routine run in its bot's
  chat, and the chat showed its tool calls until the reader hid them. On
  2026-11-11 the owner, scrolling a column of half-hourly "Routine ·
  Triage Sentry errors" lines that found nothing, asked for less: the
  chat now hides tool calls by default, and while they are hidden a
  routine run that only ran tools is left out. The wrench shows both.
- `design/sessions/cloud-agents.md` ("The chat of a cloud session") had a reply
  typed in a Claude Code cloud session's chat reach the agent only while
  its Stop hook waited (up to two minutes); one typed later sat until a
  next turn that never came. On 2026-11-11, as decision 2 there said, a
  reply no hook takes within 15 seconds is sent from an online host signed
  in to the session's claude.ai account (`claude -p … --cloud <id>`, the
  link's `cloud.reply`), which wakes the session; the console shows it as
  sent until the transcript has it.
- Pages under a parent (a project, an automation, Add a host, a host's
  Desktop) opened with a breadcrumb line above the title, some under a
  Back pill as well. On 2026-11-12 the owner asked for no breadcrumbs
  in the console: each such page keeps only the Back pill
  (`EditorPageBack`), and `PageHeaderCrumbs` left the design system.
- `design/bots/bots.md` §1 (2026-11-08) sent a bot to the next route
  after a failed step, and had it "keep going until the request is done or
  you are blocked, then stop". On 2026-11-12 the owner saw a bot's
  half-hourly routine answer "the designated session is still closed" for
  hours and asked for bots that stop at a blocker and think of a solution
  that makes sense. A blocker is now the bot's to solve before it reports
  it (a closed session is replaced by a new one with the same task), within
  its permissions and instructions and never around a "no", and a routine's or a
  loop's run is told so in the note that opens it. It is also told never
  to report the same blocker twice, which a bot with no way round still
  does (open).
- `design/sessions/cloud-agents.md` ("The console") had send in Cursor's cloud
  open Cursor's agent page in a new tab, opened in the press so no popup
  blocker refused it, and go to the session. On 2026-11-12 (issue #836) the
  tab sat blank while Cursor answered and closed empty when Cursor refused
  the launch. Send now opens no tab and goes to the session, as every start
  does; the session's page ("Open in Cursor") and its row link to Cursor.
- `design/bots/bot-routines.md` §6 ("Quiet turns", 2026-11-06) had a
  quiet turn write no message because the bot was told to write nothing
  after `nothing_to_report`. On 2026-11-12 a bot with a blocker it could
  not get round, and its person already told, called it and wrote the
  blocker again on every run. On 2026-11-13 the silence is kept in code: a
  turn that ends on `nothing_to_report` keeps no message, whatever the
  model wrote before or after the call.
- `design/bots/bots.md` §4.1 had the built-in skills (`oppenheimer`,
  `recap`) live in product code only, so Settings → Skills listed none of
  them and a bot saying it "used the `oppenheimer` skill" pointed at
  nothing the person could find. On 2026-11-12 the owner asked to see them:
  the page lists them under the bot's own in a read-only "Built in" group,
  with a view of the instructions and no edit or delete.
- `design/console/inbox.md` ("As built") headed the clear reading pane
  "Nothing needs you", left-aligned. On 2026-11-14 the owner asked for it
  to be warmer: it reads "You're all caught up", centred under a small
  drawing of an empty tray; the line under it is unchanged.
- The codebase was to keep every app the starter ships, but on 2026-09-23
  the apps the MVP did not use were pruned, the mobile app among them. On
  2026-11-14 the owner started 0.5 as a native Expo app: `apps/mobile` came
  back with its kit and design system, as a shell first (sign-in and the
  five tabs, Account working), push as its own slice, and no sign-up on the
  phone (`design/clients/mobile.md`).
- The 0.5 shell first drew the export's frosted tab bar and cards solid,
  since React Native has no blur of its own. On 2026-11-15 the owner asked
  for native Liquid Glass everywhere it exists: the tab bar, selects and
  back buttons are the platform's own controls, and floating surfaces are
  `UIGlassEffect`, so iOS 26 draws Apple's Liquid Glass
  (`design/clients/mobile.md`).
- 0.5's shell left sign-up to the web, where the workspace is named. On
  2026-11-15 the owner asked for the whole auth flow on the phone: Create
  account, the workspace step, Ready, forgot and reset password, all in the
  native frame; GitHub and the first host stay the computer's
  (`design/clients/mobile.md`).
- `design/channels/answering-on-telegram-and-whatsapp.md` §2 (2026-11-09) had
  the owner link opened from the console with its code never shown. On
  2026-11-15 the owner, with no Telegram app, opened it on Telegram Web,
  which drops the `start` code, and had to type `/start <code>` by hand.
  Under a link just made the console now also shows that message, with
  Copy, and opens the bot's chat on Telegram Web.
- `design/bots/bots.md` §1 (2026-11-11) had a new bot end a reply that
  did the work its first message asked for with its name and job
  questions. On 2026-11-13 the owner found asking its name after the task
  odd and the welcome too long: work is now just done, and the welcome is
  a few warm sentences with no list. A name or job that matches one of the
  owner's projects now says which project the bot is for.
- `design/bots/bots.md` §1 (2026-11-08) had a bot whose own session
  failed on a host it chose, for a reason that looked like the host's,
  offer the task on another host and start it only on a yes, since only
  the session's untrusted words said the host was at fault. On 2026-11-15
  the owner saw a bot stop at "then I can retry" with other hosts online
  and asked for bots that look for another way: the bot now starts its own
  task on another capable host, its approval level deciding whether that
  asks first, and never moves off a host the person named.
- `design/bots/bots.md` §1 had a new bot never pick or suggest a name of
  its own (2026-11-10, from OpenClaw's `BOOTSTRAP.md`), say nothing about
  its name after a first task (2026-11-13), and take the next of Juno,
  Milo, Wren… in order, so every workspace's first bot was Juno. On
  2026-11-15 the owner asked for the opposite on each: the welcome suggests
  a name, a first task ends with one line that the bot has no name yet, and
  new bots take a physicist's name at random. The failure rules of
  2026-11-08 to 2026-11-15, a page of cases, became four lines in Claude
  Code's manner, keeping the limits the incidents earned.
- `archive/vision-and-plan.md` §5 rejected Electron because state must live server-side, and
  the desktop spike (`research/desktop-app-spike.md`, 2026-10-18) kept that
  rule with Electron on the hosted console. On 2026-11-16 the owner chose
  Electron over Tauri for the desktop, on the measurements in
  `research/desktop-electron-vs-tauri.md`: on Linux Tauri saves download
  size (2.3 vs 86 MiB) and costs memory, start-up time, Rust and a WebView
  per platform. Tauri is reconsidered only if download size starts to
  matter, and then measured on a Mac first. State still lives server-side.

- `design/sessions/session-previews.md` put the Browser and Simulator in a
  preview pane of their own, as pill tabs. On 2026-11-16 the owner asked
  for side chats, terminals and bots beside a session: that pane became the
  side pane (`design/console/side-pane.md`), where the previews are three
  of the things the launcher opens, each a tab beside a shell, another
  session or a bot's chat.
- `design/console/side-pane.md` §1 listed Terminal, Agent, Session, Bot
  and the previews as the launcher's rows, and the session's bar held its
  name, its state and the worded Terminal / Chat switch. On 2026-11-24 the
  owner asked for tabs and a calmer layout (`design/console/session-tabs.md`):
  open sessions and bots are tabs in a one-line bar, the state moves to the
  tab's dot and tooltip, and the launcher is large rows with Agent, Session
  and Bot folded under Side chats.
- `design/console/session-tabs.md` §1 left New session without the tab
  strip. The same day, once it shipped, the owner asked for the tabs to stay
  there too: New session's bar is the strip with a lit New session tab that
  is not kept. The bar is 45px with its controls on the medium rung, on the
  page's own ground rather than the grey band §3's contrast pass first gave
  it.
- `design/console/session-tabs.md` §1 then put the 45px tab bar on the
  page's own ground (the terminal's grey on a session, the canvas's black
  on New session). Later on 2026-11-24 the owner asked for the grey
  everywhere ("I liked that the tabs have the gray color", "never full
  black"): the bar stands on the terminal's ground on New session too, so it
  does not change when a session is created. Only the
  tabs stay on the medium rung; the bar's other controls go back to the
  small one.
- `design/bots/bots.md` §3 greeted an empty bot chat at 34px, asking for
  a job over four tiles (next-step pills once it had instructions), over the
  stacked composer. On 2026-11-16 the owner found it loud in the side pane
  and then on the page: the chat greets with the bot's face, its name and
  one line, over the composer's one-row layout, in both places.
- `design/plan/plan-calendar.md` §1 drew the calendar nearly
  achromatic: busy events in ink on the control wash, free ones and
  automation runs muted, only a Google account's ring in its colour. On
  2026-11-17 the owner asked for colour, like Google Calendar's: each item
  is a wash of its colour with a bar down its edge (personal events blue,
  tasks violet, each Google account its own; automation runs stay grey),
  and the first Google accounts moved off blue and violet to keep the
  legend unambiguous.
- `design/plan/plan-calendar.md` counted every item of the view in the
  header whatever layers were on. On 2026-11-17 the owner asked for filters
  (kind, project, status, who added a task, §7) and the counts now follow
  what the calendar shows: a hidden layer counts nothing.
- `design/bots/bots.md` §8 put a bot's prompt files in two folders,
  `system/` and `turn/`, with the wakes in `turn/`. On 2026-11-18 the owner
  asked to expand that with sibling folders: what opens a turn an event
  started is `wake/` now, and `turn/` keeps what a turn carries besides
  its opening (`research/prompt-file-formats.md` §4.1).
  started is `wake/` now, and `turn/` keeps what goes with a turn the
  person started (`research/prompt-file-formats.md` §4.1).

- On 2026-11-17, a runner-started Codex cloud session was confirmed complete
  while its console link opened only the Codex home page. The console now
  preserves the thread id at `https://chatgpt.com/local/<id>`
  (`design/sessions/cloud-agents.md`, "On Codex's current cloud").
- `design/console/screens.md` had GPT-6.1 Sol as Codex's default. On
  2026-11-17 OpenAI released GPT-6.2 Sol and GPT-6.2 Astra, and the owner
  asked for both in new sessions and in bots: they lead Codex's list,
  GPT-6.2 Sol is the default, and OpenCode's `openai/` row gains both. The
  OpenAI and ChatGPT bots read Codex's list, so they follow.
- `design/plan/plan-calendar.md` let a task leave TODO only by moving
  its TODO day, which a due date today or overdue overrides. On 2026-11-18
  the owner asked to remove a task from TODO, and chose that removing one
  keeps it off every day, its due date included, until it gets a TODO day
  again or its due date changes (`task."offTodo"`).
- `design/bots/bots.md` §2 had a summary job delay itself until the
  reset on a refusal for "rate or quota", but a spent credit or a refused
  key carries no reset, so it went to the queue's eight retries and each
  job's last one was reported as an error (Sentry OPPENHEIMER-API-7,
  14–17 Nov). On 2026-11-17 a job the provider refused for the account
  (`usage_limit`, `credential`) ends without a retry or a report; the next
  turn past the threshold folds again once the account is sorted.
- `design/channels/whatsapp.md` §3 kept a message's media on the phone, the bot
  told only its kind ("[audio]"). On 2026-11-18 the owner asked for bots
  that hear voice notes: the runner keeps each voice note's media key and
  path for 48 hours and hands the audio over when asked
  (`whatsapp.media.get`), and the API hears it through voice's providers
  when the turn the owner's voice note queued starts, keeping the transcript
  on the row, never the audio. Images and the bot's own voice replies come next.
- `design/channels/answering-on-telegram-and-whatsapp.md` §2 (2026-11-09) had a
  group, and any allowed contact, added only in the console, from a list per
  number. On 2026-11-18 the owner asked for a bot to do it too, in the
  conversation with the person who confirmed the number, and to see and
  manage the list in Settings: a bot allows a chat, and picks the bot that
  answers there, with `allow_whatsapp_chat`, offered only in the owner's
  console chat and their own chat with the number; Settings → WhatsApp lists
  the allowed chats with who allowed each, their bot and Remove. Which bots
  answer on a number is its default plus a bot per allowed chat, not a list
  of bots per number (`design/channels/whatsapp.md`, open question 1).
- `design/runner/runner-install-and-update.md` §5 (2026-11-04) had a Mac
  that a runner from before the bundle updated run the bare binary out of
  the new archive, then reinstall itself as the bundle. That bare binary is
  the bundle's executable, sealed to the bundle by its signature, and macOS
  kills it outside the bundle, so no Mac on 0.1.12 or older updated to 0.1.13
  or later (seen on 2026-11-19, with 22 failed stages left in `.staging`).
  With one Mac on the runner, already moved by hand, the owner chose on
  2026-11-20 not to build a way across: §5 now says such a Mac is moved by
  hand. A failed stage is now deleted, and a boot sweeps old ones.
- `design/foundations/control-plane.md` named a session from its first prompt
  only, once. On 2026-11-19 the owner asked for names that follow the
  conversation: after the agent answers the person's second prompt, a
  derived name is written once more from their prompts so far
  (`source: conversation`); a name a person typed is never replaced.
- `design/channels/answering-on-telegram-and-whatsapp.md` §4 (2026-11-09) sent a
  channel turn's answer once, at its end, and had a message sent meanwhile
  wait for the next turn: asked to check something, the bot went quiet for
  minutes, then answered. On 2026-11-20 the owner asked for a bot that
  answers first, works, and comes back with the result, answering what they
  ask in between: on the owner's own chat, what the bot writes before a tool
  call goes out as the call begins ("On it, checking your sessions"), a
  message sent meanwhile steers the running turn as a console message can,
  and the end sends only what came after the last call. Telegram's typing
  action and the fifteen-second line are not built.
- `design/bots/bots.md` §3 first kept a bot's "done" dot on the device (2026-11-20):
  what you had seen was the bot's last message time while its chat was open,
  per browser, beside the green dot on a working bot's face. The owner asked
  for the bots to read exactly as the sessions do, so the same day the read
  moved to the API (`bot."acknowledgedAt"`, set by opening the chat, on every
  device, only the bot's replies counting), the amber dot took in questions
  and failed turns, the green face dot went, and Mark as unread came in as a
  device mark like a session's.
- `design/channels/answering-on-telegram-and-whatsapp.md` §3 (2026-11-09) gave a
  contact's turn the customer turn's narrow tools: answer, the bot's
  documents, memory for the conversation, `hand_off`. On 2026-11-20 the
  owner asked for WhatsApp groups and other people to be answered next; the
  first version gives a contact's turn no tools at all, and counts its limit
  of 20 turns an hour per chat rather than per person. The narrow tools
  come after.
- `design/channels/answering-on-telegram-and-whatsapp.md` §2 (2026-11-18) had a
  chat allowed only by asking a bot in the owner's own chat, Settings
  listing the allowed ones, at most 50 per number. On 2026-11-20 the owner,
  with 25 groups and 200 contacts in mind, asked for settings that scale
  and for a bot to show its gateways: Settings lists every chat a number
  has seen, with search, filters and changes to many at once, and choosing
  a bot there allows the chat; a bot's settings show the chats it answers
  and add more. Only listed chats are answered (no catch-all), and a
  number allows up to 1,000.
- `design/runner/runner.md` ("Close") ended a session with `tmux
  kill-session` and took its hangup to end the agent. On 2026-11-21 one
  host ran out of memory with ~110 agents of closed sessions still
  running, because Claude Code ignored the hangup: the `pty` wrapper now
  kills its program's group 10 s after the hangup, closing a session
  confirms its processes are gone, and the daemon ends any agent left by
  a session that is over every 5 minutes. Nothing changed about tmux
  sessions it does not recognise (still reported, not reaped).
- `design/channels/answering-on-telegram-and-whatsapp.md` §5 (2026-11-20) woke a
  bot in a group only when a message @-mentioned the number or replied to
  it, and listed only the chats a number had seen a message in. On
  2026-11-21 the owner found a group set to a bot silent ("not answering")
  and People empty: a group the owner sets to a bot now wakes it on every
  message with words (up to 120 turns an hour per group; 20 stays a
  person's chat's), and the runner reports the groups the number is in
  and its saved contacts on connect and on each change (`whatsapp.chats`),
  so Settings lists them before anyone writes. The owner's own chat is
  listed first among People, answered by the default bot.
- `design/bots/bot-routines.md` §7 made the chat a routine's only
  editor: the Routines tab's Edit put "Edit your routine: *name*" in the
  composer. On 2026-11-21 the owner asked to edit one by hand: Edit opens
  a dialog for its name and prompt, and only when it runs (its triggers)
  is still changed in the chat.
- `design/console/voice.md` (2026-10-17) heard dictation on the ChatGPT sign-in
  or the deployment's `VOICE_STT_*` server, and bots spoke voice notes only
  on `VOICE_TTS_*`, all fixed by env. On 2026-11-21 the owner asked for it to
  be configured with the keys: Settings → Model providers adds Groq and
  ElevenLabs (voice only) and a Voice tab choosing, for the workspace,
  the transcription provider and model, the voice-note provider, model and
  voice, and the polish model or none. A choice is tried first, the old
  order after it; the env servers stay as the last provider.
- `design/bots/bot-routines.md` §8 slice E planned a routine's webhook as
  `POST /automations/webhook/{id}` with a key in `Authorization: Bearer`. Built
  on 2026-11-20 (#953) with the token in the URL instead,
  `POST /api/v1/routine-webhooks/{token}`, optionally signed with an HMAC
  secret, issued and revoked on the Routines tab, since the senders it is for
  are often given a URL and nothing else (the note's Decided, 2026-11-20).
- `design/channels/channels.md` §7.2 had one Oppenheimer Slack app per Slack
  workspace, speaking as each bot. On 2026-11-20, asked for a way to ask a
  bot from Slack (JordiParraCrespo/oppenheimer#954), each bot got an app of
  its own instead, so it has its own name and face and nothing routes by
  mention (`design/channels/slack-for-bots.md`): made from a manifest the console
  fills in, its token and secret pasted and sealed, answering only its
  owner's Slack user in the thread asked in. A channel turn that ends on an
  approval card now says so with a link, on Telegram and WhatsApp too.
- `design/bots/bots.md` §4.4 made every GitHub write of a bot's in the owner's own
  name (2026-10-20). On 2026-11-20 a bot became askable on GitHub (§3.3,
  issue #952), and its answer there is posted by Oppenheimer's App instead:
  it is told apart from what the owner wrote, and the App's comments wake
  nothing (`loopGuard`), so an answer never asks a bot again. The guide's
  "writing to a bot only in the console" stopped holding the same day.
- `research/visuals-in-the-chat.md` §6 and `research/generative-ui-in-chat.md` §6
  proposed visuals in the chat and left them unbuilt. On 2026-11-24 the
  owner asked for all of it: Mermaid and math in every chat's Markdown, one
  typed visual format (`@oppenheimer/shared/schemas/visual`) drawn by bots
  (`show_visual`) and sessions (`runner sessions show`, the runner's MCP
  `show_visual`), an `html` block run in a sandboxed frame on
  `visuals.<preview domain>` behind the `visual_html` flag, a permission card
  in the session chat, a form bots can ask the person to fill, a running
  command's live tail, and the chat's small markers. Picks taken where §8 of
  each asked: no chart library, the frame's network closed, a visual placed
  where it was called, and a link in a visual opening only once the reader
  says so. The owner kept HTML visuals on (2026-11-24) knowing one residue a
  page cannot close: a fragment's script that navigates its frame or inserts
  a frame is refused and the visual ended, but the browser looks the target's
  host up in DNS first; `visual_html` turns HTML off.
- `design/console/inbox.md`, "As built: the Inbox in Plan" (2026-10-29),
  made the Inbox Plan's first section at `/plan/inbox`, with no rail item.
  On 2026-11-24 the owner asked for it to be one of the platform's core
  features, with its own page, and as easy to answer and move on from as a
  swipe: it is the rail's first item again at `/inbox` (the Plan address
  redirects), with a dot and a count, and no sidebar, Plan opens on its board, and the reading pane is a deck of cards
  answered by number keys or a swipe ("Its own page, and a deck").
- `design/console/screens.md` said only opening a stopped session in the console
  brings it back (2026-11-24), so a bot whose session stopped idle had to ask
  the person to open it. The same day, after a bot did exactly that, a bot
  restarts a stopped session itself with `restart_session` (`design/bots/bots.md`), and
  `opp sessions restart` and the MCP server's `restart_session` expose the
  API's restart to people and agents elsewhere.
- `design/bots/bot-subscriptions.md` §4.2 had a bot's look at a task it handed off
  stay quiet (`nothing_to_report`) while the task was on track, so the chat
  showed only "Checked on session". On 2026-11-23, after the owner had to
  ask a bot whether the release it delegated had finished while it still
  ran, each look that finds the task moved says in one line where it stands; `notify` stays for
  what is off.
- `design/bots/bot-subscriptions.md` §4.2 said nothing but a subscription or the
  hourly heartbeat brings a bot back, so a bot was told never to promise to
  come back to anything else. On 2026-11-23, after a bot said it would
  verify a release before calling it done and went silent, a bot checks
  back on anything it delegated or waits on with `check_back` (§7.3): a look
  at a time it names, or on a backoff, for a day.
- The bots' prompt files were sorted by where their words are sent
  (`system/`, `turn/`, `wake/`, `jobs/`, `tools/`, 2026-11-18). On
  2026-11-23 they were sorted by capability instead, one folder each
  (`core/`, `mail/`, `sessions/`, `github/`…), the kind becoming the file's
  first word (`mail/tools-write.md`), so everything a bot is told about one
  area is in one place and a new area is a new folder
  (`apps/api/AGENTS.md`, "What a model is told is prose").
- A bot's how-to for a capability was a section of every turn's system
  prompt that offered the capability's tools. On 2026-11-23 the parts only
  some turns need became built-in skills, listed by one line and read with
  `use_skill` when the work comes up, as Codex and OpenClaw keep theirs:
  `watch-inbox` (mail), `use-a-computer` and `use-a-browser`. What must hold
  on every turn (ask before sending or buying, never type a password) stayed
  in the system prompt (`design/channels/mail.md`, Decided;
  `research/lessons-from-codex-and-openclaw-on-context.md`).
- Every bot tool went to Claude on every turn (`alwaysLoad`, "a bot's tools
  are few"); with every area on that is about 39,000 tokens of definitions,
  five times the system prompt. On 2026-11-23 a capability's tools became
  deferrable: on Anthropic's own API Claude Code's tool search defers them
  once their definitions pass about 5,000 tokens together
  (`DEFER_TOOLS_ABOVE_CHARS`; Claude Code's own `auto`, a tenth of the
  window, never deferred with a large window) and the model finds what it
  needs, while the bot's own tools (memory, skills, questions, notices)
  and the tools a built-in skill calls always load. GLM and the OpenAI engines send every tool as before.
- `design/channels/whatsapp.md` §3 kept an image on the phone, the bot told
  "[image]" and the caption, after voice notes became the one exception
  (2026-11-18). On 2026-11-24 the owner reported that the WhatsApp bots
  cannot see images: the runner keeps each image's media key and path for
  48 hours as it does a voice note's, and when the turn the image woke
  starts the API asks for it (`whatsapp.media.get`, `kind: "image"`), the
  runner scaling one past a link frame to a JPEG that fits; the bot's chat
  keeps the copy as an image of the message and the bot sees it.
- `design/console/inbox.md` counted a session as waiting on you once its agent had been
  blocked 30 s, measured from the runner's second report 15 s in, so a
  question reached the Inbox about a minute after it was asked. On
  2026-11-23 the 30 s went: a block a second report confirms is waiting on
  you at once, and the runner sends that report 3 s after the first
  ("A question reaches you in seconds"). Codex's and OpenCode's detection
  rules were rewritten from their real screens the same day.
- `design/channels/slack-for-bots.md` §4 cut a bot's Slack answer at 3,900
  characters, into several messages. On 2026-11-24, copying Orca's Slack
  fixes, an answer goes in one message up to 39,000 (Slack folds it behind
  "Show more"), the owner's message carries a 👀 reaction while the bot
  works, mentions arrive by name, secrets are redacted in what goes to
  Slack, and images the owner shares reach the bot (§1 said the bot reads
  only words); the manifest asks for `reactions:write`, `users:read` and
  `files:read` too.
- `design/sessions/agent-tools.md` §2 left a browser notification for later. On
  2026-11-24 the console raised one, opt-in per browser from the Inbox's
  filter menu, for each session that comes to wait on the reader and each
  agent notice, in a tab they are not looking at (`design/console/inbox.md`, "A
  notification in this browser").
- `design/sessions/agent-tools.md` §3 left the wake in a session's chat as
  the prompt it typed, so every pull request event and wake note showed as
  if the person had sent it. On 2026-11-29 the owner asked for the wake
  and not the line: the chat leaves out every line the host frames as
  `<oppenheimer from=…>` (a pull request's event, a wake the agent set, a
  child's report), and the agent's answer reads on in the turn before it.
  The terminal still shows the line as typed.
- `design/sessions/agent-tools.md` §3 woke a session on every comment and
  review by an insider, its owner's included. An agent comments with `gh`
  under its owner's login, so its own "retest" woke it again, twice when it
  commented twice. On 2026-11-29 a comment or review by one of the session
  owner's own GitHub accounts, matched on GitHub's user id rather than the
  login a rename changes, wakes none of their sessions; a check, a merge and
  anyone else's words still do. The owner talks to their agent in the
  console, not on the pull request.
- `design/console/inbox.md`, "Its own page, and a deck" (2026-11-24),
  put Done, Snooze, Deprioritize and Delete over the card and Later on it,
  with E, S, L and a swipe left for Later. The same day the owner asked for
  fewer choices: the card shows only its answers, a dock under it has
  Previous, Done and Next, a card that waits on an answer (a blocked
  session, a bot's approval) has no Done, a questionnaire goes one question
  at a time, and Mark as done takes up a task an agent made, as Dismiss did
  ("The card's actions, reshaped").
- `design/channels/answering-on-telegram-and-whatsapp.md` gave a contact's
  turn, and any turn in a group, no tools, so it could only ever answer in
  text, and a bot told to answer a group by voice never could. On
  2026-11-24 such a turn may answer as one voice note where
  `send_whatsapp_voice_note` would run in that chat without asking (a
  standing yes for the chat, or the tool allowed outright with no ask
  rule) and the
  workspace can speak: it is told so, marks its reply, and the reply goes
  as the note and never also as text, falling back to text when it cannot
  be spoken or sent (`design/channels/whatsapp.md`, 2026-11-24). It still gets
  no tools.
- `design/channels/answering-on-telegram-and-whatsapp.md` (2026-11-21) had
  every line with words in an allowed group wake its bot, and the bot
  answered every one, lines meant for others included. On 2026-11-25 the
  bot reads the group's last messages, works out who the new line is for,
  and keeps out of what is not for it by replying `[silent]`, which is
  sent to no one (§5, 2026-11-25). Every line still wakes it.
- The Chrome extension (`apps/extension`) told only about Claude Code cloud
  sessions, and sent Oppenheimer their states without reading anything
  back. On 2026-11-24, connected to Oppenheimer, it also reads the
  workspace's open sessions with the same token and tells, with a Chrome
  notification and its badge, each session on the person's hosts that comes
  to wait on them and each agent notice (`design/console/inbox.md`, "The Chrome
  extension tells about your hosts too").
- `design/console/screens.md`'s sidebar filter menu took one host. On
  2026-11-24 the owner, filtering to their Mac Studio, wanted a second
  machine beside it: the Host facet takes several hosts, as Repository
  does, a chip each, and lists a session on any of them.
- `design/console/inbox.md`, "Bulk actions" (2026-11-11), showed a row's
  checkbox only on hover, and the owner did not find it. On 2026-11-24
  Select in the list's head shows every checkbox, and X checks the item on
  the deck ("Selecting, found at a glance").
- `design/console/inbox.md`, "As built: the console" (2026-10-26), had
  Show done on by default, so a done item stayed in the list struck
  through. On 2026-11-24 the owner asked that it leave: Show done is off
  unless turned on in the filter menu ("Done leaves the list").
- A bot's `react` tool worked in its console chat only, refusing on a
  channel's conversation ("answer in words"). On 2026-11-24 the owner asked
  for the bot to decide its reactions on the channels too, keeping Slack's
  automatic 👀: it reacts on Slack as its app and on WhatsApp as the number,
  without asking, in a chat it answers (`design/channels/slack-for-bots.md` §4,
  `design/channels/answering-on-telegram-and-whatsapp.md` §4). Telegram still
  takes none.
- `research/device-streaming.md` ("A host's desktop") left the pointer to
  the screen-sharing server, and a watched Mac showed none: Apple's Screen
  Sharing sends the cursor's shape but never where it is. On 2026-11-24 the
  runner took that over: it reads the pointer with CoreGraphics and sends
  `desktop.pointer` while the reader watches (`design/foundations/protocol.md`),
  and the console draws the host's cursor there.
- `design/console/screens.md` drew a stopped session as a pane with a
  Restart button, and `design/runner/runner.md` §5 kept every session running until
  someone stopped it. On 2026-11-24, after reading how Orca hibernates
  agents (`research/session-resume.md`), opening a stopped session
  as its owner restarts it, and the button is the fallback for a restart
  that fails. The runner also stops, never closes, a session left `done`
  or `idle` and unwatched for two hours (`RUNNER_IDLE_STOP`).
- `design/console/inbox.md` ("You're all caught up", 2026-11-14) kept the
  list's empty state as one muted "Nothing needs you." row. On 2026-11-24
  the owner asked for more: the list shows "Inbox zero" over a check in a
  green disc, and "No matches" when filters match nothing ("Inbox zero").
- `design/bots/bots.md` (§1, "Its provider, model and effort") had a
  bot on Auto send no effort, so its turns ran at the model's own default.
  On 2026-11-25, after Oppie barely reasoned at GPT-6.2 Sol's `low` and
  widened a job it was given, Auto runs at a floor of `medium` on a model
  whose default is lower, and "How a turn goes" says to do what was asked
  and nothing more.
- `design/bots/bots.md` §4.2 kept a host's switches for bots
  (`runner exec`, `runner computer`, `runner browser`) on the host alone,
  never written by the control plane. On 2026-11-24 the owner, told by a
  bot to run `runner browser on` after saying "do it yourself", did not want
  that guardrail: a bot changes them with `set_host_settings` when the
  person asks in their own chat ("The host's switches").
- `design/runner/direct-terminal-path.md` (step 0) drew the keystroke
  round trip, `echo p50 / p95 ms · path`, in the session's bar when a
  `localStorage` switch was set, and gated each step on it. On 2026-11-24
  the owner did not want it in the header: it is gone, and the netsim
  bench times keydown to echo in the page instead.
- `design/console/inbox.md` ("A notification in this browser",
  2026-11-24) told only a session that comes to wait on you and an agent's
  notice. The same day the owner asked for more: a turn that ends (the
  row's blue dot) is told, a session left amber or blue for thirty minutes
  is told once more, and Mute notifications in a row's menu silences one
  session on this browser ("A finished turn, a long wait, and a mute").
- `design/console/inbox.md` ("A finished turn, a long wait, and a mute")
  put Mute notifications beside Mark as unread on a session row's menu.
  The same day the owner asked for a sublevel: both moved into a
  Notifications & read pane.
- `design/clients/mobile.md` ("A shell first", 2026-11-14) had each of the
  phone's five sections fill in a slice of its own. On 2026-11-18 the owner
  postponed the Pull requests tab: it stays a placeholder while the other
  four are built ("The Pull requests tab waits").
- `design/bots/bots.md` §5 gave a bot two levels: Approve for me (what
  reaches outside Oppenheimer asks) and Full access (everything runs, but
  trashing mail, archiving a project and a session at full access still
  asked). On 2026-11-25 the owner asked for an auto mode and a "dangerously
  skip permissions" mode, and chose the sessions' three levels: the old
  Approve for me is now Ask for approval (stored bots moved to it,
  unchanged), Approve for me is a reviewer that lets what the owner asked
  for run and leaves the rest on the card (`research/auto-mode.md`), and
  Full access raises no card but the owner's own Ask, an ask rule and
  sending mail ("three levels, and Approve for me is a reviewer").
- `design/clients/mobile.md` ("Native Liquid Glass, wherever the platform
  has it", 2026-11-15) named the tab bar, selects, back buttons and floating
  glass as the platform's. On 2026-11-25 the owner widened it to every
  control the platform has: switches, checkboxes, segmented controls, menus,
  alerts and sheets are SwiftUI's or Material 3's too, and the design
  system's JavaScript look-alikes (dialogs, popovers, dropdown and context
  menus, tabs, toggle groups, radio groups, the @gorhom bottom sheet) were
  deleted.
- The same day the owner asked for Material 3 Expressive on Android (Google's
  "Start building with Material 3 Expressive"): the native controls take the
  exact brand blue (#0071E3, kept exact by a patch to `@expo/ui`) instead of
  the wallpaper's colours, the list searches become Material's search bar,
  waits become Expressive's wavy circular indicator (not the shape-morphing
  one, which the owner did not like), the Android tab bar is quiet (icons
  only, ink on a soft grey pill) in the app's light or dark instead of
  Material's stock purple, and
  Run now becomes the one hero action, an extended FAB.
- `design/sessions/session-share-links.md` drew Share as a dialog that opened on Share session (who,
  permission, for how long) and switched to Sharing once shared, and the
  guest page as a narrow card under the wordmark. Share is now one panel,
  a popover off the session bar's Share button (the same panel in a dialog
  from a row's menu), whose choices apply to a live share as they are
  picked; the guest page is the session's own bar and a full-width
  terminal ("Share as a popover").
- `design/console/screens.md` and `design/bots/bots.md` called the middle
  permission level, sessions' and bots' alike, "Approve for me". It is now
  "Auto" (2026-11-27): the same level, stored as `auto`, under a shorter name
  the owner asked for.
- `design/console/session-tabs.md` drew a session's tabs 240px wide, and New
  session's plus took no room while it stepped aside, so the tabs narrowed
  when a session was created. Tabs are now 160px, and the plus keeps its room
  on New session ("no layout shift when creating a new session").
- `research/cloud-agents.md` §5 A proposed Remote Control (`--rc`) for host
  sessions and nothing ran it. Since 2026-11-26 a host's own switch,
  `runner remote-control on`, starts its Claude Code sessions with it, so
  they open in the Claude app too; a switch in the console is the next
  pull request ("Remote Control for host sessions" in
  `design/sessions/cloud-agents.md`).
- `design/sessions/cloud-agents.md` ("Remote Control for host sessions",
  2026-11-26) made Remote Control a switch per host, `runner remote-control
  on`. On 2026-11-29 the owner asked for one switch for the account: "Show
  sessions in the Claude app" in Settings, Agents, which the control plane
  sends to every host at its hello and when it changes; the command only
  shows it now.
- `design/console/inbox.md` ("A finished turn, a long wait, and a mute",
  2026-11-24) told a session left amber or blue for thirty minutes with a
  browser notification. On 2026-11-27 the owner asked for that reminder to
  be an Inbox item instead: a session left unread (blue) for thirty minutes
  is listed as waiting to move forward, the notification is gone, and a
  check in the sessions sidebar's menu, on by default, turns it off ("A
  session left unattended is an Inbox item"); its card opens the session,
  streamed, to reply in, as a bot's notice opens the bot's chat, and a
  row's Mute notifications keeps that one session out of it.
- On 2026-11-26 the owner had `product/` restructured. It had three homes
  for design (the numbered notes at its root, `versions/mvp/`,
  `next-steps/`), and most of `next-steps/` was built. Now the design is
  `design/<area>/`, the MVP's notes keeping their numbers and the former
  next steps losing their version prefixes; the root `archive/vision-and-plan.md`, `archive/terminal-first.md`, `archive/targets-and-github-auth.md`, `archive/machines-and-vm-provisioning.md`, `archive/security-review.md`, `archive/github-experience.md`, `archive/multi-account.md`, `archive/mvp.md`, `archive/reuse-gha-runner.md`, `archive/github-app-install.md`, `archive/sleep-wake-and-pricing.md` and `archive/workspace-layout.md` are
  `archive/`; `research/reviewing-at-agent-speed.md` is research; the version order is `roadmap.md`; the
  three decision logs are this file; the design exports are `mockups/`, and
  the code behind research notes is `research/spikes/`. No decision in a
  note changed with the move.
- The same day, the owner had the numbers dropped as well. The design notes
  kept the MVP's numbers in the restructure (`02-runner.md`, cited as
  "02 §6"), and "note 04" meant a planning note: the same number could name
  two notes, and the citations read as a code. Now no note carries a number,
  and every citation is the note's path, relative to the note citing it
  (`../runner/runner.md` §6). Where a line was ambiguous, the note it meant
  was read from its context.
- `design/sessions/session-share-links.md` kept a view-only guest out of
  tmux entirely, which left its terminal unable to scroll: its wheel never
  reaches tmux, and tmux's copy mode is the pane's, so passing it through
  would scroll the owner's view. Since 2026-11-27 a guest scrolls back
  through a page of the pane's scrollback, read with `capture-pane -e` and
  drawn over the live grid in their own tab (`history.ask` and
  `attachment.history`, `design/foundations/protocol.md`); the owner's pane
  never moves ("a watcher scrolls back without moving the pane").

- `design/console/screens.md` had a member who could only request an
  organization's GitHub install connect it once an owner approved, by
  choosing the organization again. Since 2026-11-27 only the
  installation's own account or an owner of its organization can connect
  it (a security review: GitHub lists an installation for anyone with
  access to one of its repositories); the owner approves and connects it
  themselves.

- `design/foundations/auth.md` kept the starter's roster, invitation and
  team routes only out of the console. The server now refuses Better
  Auth's own `/api/auth/organization/*` writes too (2026-11-27, security
  review B): they answer 404, the façade is the one door, an invitation
  needs a verified email to accept, a replayed acceptance grants the
  member's current role, and leaving or being removed revokes the API
  tokens pinned to that workspace. Platform `admin` no longer holds
  `set-role` (review F).

- `design/bots/bot-subscriptions.md` (2026-11-03, the owner's call) let
  anyone who can comment on a followed pull request wake the bot, and
  `design/automations/automations-architecture.md` let any GitHub event on
  a watched repository fire an automation or routine. Since 2026-11-27
  (security review E) only events the repository's insiders cause (its
  owner, members and collaborators, by GitHub's `author_association`; a
  check only on the repository's own branch) fire a run or wake a bot or
  session; a stranger's issue, comment or review starts nothing, with no
  opt-out yet (`design/automations/automations-architecture.md`, "Insiders
  only"). `design/bots/bot-routines.md`: a routine webhook URL asked for
  through the API without `signed` is now signed, and a signed request is
  accepted once.

- `design/sessions/session-previews.md` named the preview's own cookie
  plainly and left the preview domain's site shared by every preview
  unsaid. On 2026-11-27, after a security review, the cookie is
  `__Host-oppenheimer_preview` (`Secure`, `Path=/`, no `Domain`), so a
  sibling preview cannot plant one, and the note advises a deployment to
  put the preview domain on the Public Suffix List, or give each preview a
  registrable domain of its own, because one app can still set a
  `Domain=` cookie every other preview is sent
  (`research/security-review-2026-11.md`).
- `design/bots/bots.md` ("Keys stay in Oppenheimer") stored one key per
  workspace and provider, and a spent key failed every turn until it was
  replaced. On 2026-11-28 the owner asked for more than one key, with the
  next one taken once a key's funds run out: a key provider holds up to
  ten, in order, and a turn the provider refuses for credit before it wrote
  anything runs again on the next key ("A provider can hold several keys,
  and a spent one hands over").

- `design/bots/bots.md` said a bot cannot see an earlier message's images
  and asks you to send one again. On 2026-11-28 a bot asked about an image
  sent seconds before, on a turn that was not sent it, asked for it again.
  Since then a turn is still sent only its own message's images, but the
  bot looks at an earlier one again with `view_image`, by the id the
  history's note gives, only an image a message of that conversation
  carries (§3.1). A turn not offered the tool (a token
  without `bots:read`, a contact's turn) is told what it was before.
- The design exports (`mockups/`, the Claude Design canvas frames the
  console was first built from) were last ported on 2026-10-13 and last
  synced on 2026-11-06; the console moved on in code. On 2026-11-28 the owner
  had them removed, and the `design-export-port` skill with them: the design
  system's code is the source now. The frames notes still name are in git
  history at `76f39e946`.

## The design

- 2026-09-12: directory created; documents seeded with decisions from
  the research notes and open questions.
- 2026-09-12: review fixes: Ephemeral lifecycle stated in scope; sleep
  scheduling aggregated per runtime VM with `runtime_vms` in the data
  model; security checklist F15 and F16 rewritten for libvirt/QEMU.
- 2026-09-12: **MVP reset to Orca-on-the-web without VMs.** Sessions
  run directly on hosts you own (direct mode), one worktree plus a tmux
  terminal each. Claude Code first, Codex next. No sleep tiers, no
  account objects, no guest image in the MVP; all VM design is deferred
  to the next slice, not deleted. Only `workspaces/` exists under
  `~/oppenheimer-ai` for now.
- 2026-09-12: sign-in is GitHub, Google, and email plus password on
  day one from a base auth project; Connect GitHub is a separate step.
  Tabs are tmux windows in one tmux session per session on a dedicated
  tmux socket. No inbound ports on hosts, relay only, Tailscale
  optional. Pairing by pasted command with a one-hour single-use token,
  plus a copyable agent install prompt served by the control plane.
  Onboarding is four screens ending on the real New session screen.
- 2026-09-15: the code starts from the Flama starter, so the control
  plane is NestJS plus TypeORM, not Hono plus Drizzle (`design/foundations/control-plane.md`). The personal
  workspace is one `organization` row per account created at sign-up;
  the starter's leads and billing modules are not composed. foundations/auth.md
  added as the one-page auth note for the MVP.
- 2026-09-18: the notes and the code disagreed about whether the console
  creates organizations, and the notes were the stale half. `/onboarding`
  is the console's one organization-creating screen and stays: it is the
  recovery path for an account whose best-effort sign-up hook did not
  provision a workspace, it creates only the caller's own, and an account
  with none cannot open any product screen until it does. "No roster, no
  invitations, no teams" is unchanged. Recorded in foundations/auth.md, root
  `AGENTS.md` and `.agents/rules/rbac-roles.md`. foundations/auth.md also now
  records that provisioning is gated on *membership* rather than
  ownership, which the MVP cannot tell apart and the teams slice will.
- 2026-09-18: the runner is designed in full (`design/runner/runner.md`): one binary with
  subcommands, no inbound port and a 0600 Unix socket for the credential
  helper and the CLI, one multiplexed link with a 4-byte stream header on
  binary frames, a snapshot on reconnect instead of a durable outbox, and
  a package map onto `apps/runner`'s hexagon. That map answers `design/runner/runner.md`'s open
  question 6 and `design/foundations/protocol.md`'s open questions 3, 4 and 5. Pairing and the agent
  install prompt keep their decisions word for word but move from `design/runner/runner.md` to `design/runner/runner-install-and-update.md`,
  where the rest of the install story is.
- 2026-09-18: **signed self-update moves into the MVP** and gets its own
  note (`design/runner/runner-install-and-update.md`). It was in `design/foundations/scope.md`'s out-list as "signed auto-update"; a host that
  can only be updated by the user pasting a command again is a support
  burden the first ten hosts already cannot carry, and the protocol needs
  the update-required hint anyway. F26 therefore moves from deferred into
  `design/foundations/security-checklist.md`'s checklist. The shape: artifacts signed with an offline key whose
  public half is compiled into the binary, a manifest the control plane
  serves but cannot forge, a safe window, selfcheck before the swap, a
  health gate and automatic rollback.
- 2026-09-18: review pass on the design, and the notes moved to match it.
  `design/foundations/protocol.md` now owns the wire — `design/runner/runner.md` §4 had grown a second copy of it — and names
  the **attachment** (one PTY on one window for one browser connection)
  as what the 4-byte stream id identifies; the two sockets have two
  shapes on purpose. Registration, uninstall and the release manifest are
  ordinary HTTPS, which is what lets a runner the control plane refuses
  on protocol grounds still fetch the version that fixes it. `design/foundations/control-plane.md` takes the
  control-plane half `design/runner/runner-install-and-update.md` had been specifying from outside, and `design/console/screens.md` takes
  the host row (version, channel, pin, last outcome). `design/runner/runner-install-and-update.md`'s swap is a
  four-state transition table rather than a paragraph, and says what
  `selfcheck` is allowed to do — not dial the control plane, not take the
  lock. F26 keeps its rootfs-image half (deferred with the VM slice) and
  gains F26a: first install is trust-on-first-use, so F26 begins at the
  first self-update, not at install. The link is a **port**, not a
  bounded context.
- 2026-09-19: **the version-1 frames win over the older screen notes**,
  after a screen-by-screen walk with the owner (PR #20). Onboarding is
  four numbered steps and a landing: sign in, name your workspace and
  its address, connect GitHub, add a host, then Ready into the console
  (`design/foundations/scope.md`, `design/console/screens.md`, `design/foundations/auth.md`). A session may span several repositories, one worktree
  each on its own branch (`design/foundations/scope.md`); the repository chip multi-selects with a
  branch pane per repository and the branch chip shows only for one
  repository (`design/console/screens.md`). Every scope chip filters. The agent chip lists Claude
  Code, Codex, OpenCode and a blank terminal with the vendors' published
  marks (Anthropic's Claude mark, OpenCode's square; none for Codex),
  and the model menu is scoped to the harness. The Add host dialog is
  the one dialog; the welcome modal is gone. Both themes. The design
  system grew the components these need (`ChipSelect` rebuilt on the
  Combobox primitive so it filters, `RepositorySelect`, `StepHeader`,
  `SlugInput`, `SuccessMark`, `SummaryCard`, `SegmentedControl`,
  `AgentMark`); the frames in `../mockups/version1/` remain the visual
  record and `design/console/screens.md` is the written one.
- 2026-09-19: **credential kinds are contributions to the auth kernel**
  (`design/foundations/auth.md`). `apps/api/src/auth` imported `api-tokens` and `users` to resolve
  a request's credential, so the layer everything is built on depended
  on two of the things built on it — and the hosts slice was about to
  add a third the same way. The kernel now recognises only what it
  issues (session, OAuth grant) and takes every other kind from a
  registry a module contributes to with
  `AuthModule.contributeCredentials`, in the spirit of
  `AuthzModule.forFeature` for resources — except that the providers go in
  the contributing module, so nothing has to be published
  application-wide to be reachable. Nothing about
  what a credential authorizes changed, and no error code moved that a
  client can see.
- 2026-09-19: the **shared vocabulary lands in `packages/shared`**, and two of
  these notes moved to match it. `design/foundations/protocol.md`'s open question 1 is **decided**: Zod is the
  source of truth for the wire and JSON Schema is emitted from it at build, with
  the Go structs generated from the committed artifact — one source, two
  languages. `design/foundations/protocol.md`'s "what rides the link" gains three messages the note had
  implied without naming: `events.append` with an `events.ack` that acknowledges
  **by idempotency key** (a WebSocket cannot tell "persisted" from "never
  arrived", so a batch is kept until every key is accounted for and resent
  otherwise), `attachment.credit` for the consumed-byte credit the flow-control
  section already required, and `credentials.grant` as the answer to
  `credentials.token` rather than an optional field on the ask. The hint
  vocabulary splits by socket: the link keeps three kinds and the attach ticket
  adds `host_offline`, which a connected runner could not coherently send about
  itself. `design/foundations/control-plane.md`'s "repositories (cached from GitHub)" becomes **not a table** —
  listed live through the installation, remembered only by the checkout that
  took it. In the scope catalog there is no `Repository` CASL subject for the
  same reason, and no `attach` action: opening a terminal is `update Session`,
  so the model stays CRUD plus `manage`.
- 2026-09-19: the runner's two ordinary HTTPS calls carry the API's
  `/api/v1` prefix — `POST /api/v1/hosts/register` and `DELETE
  /api/v1/hosts/self` — and uninstall no longer puts a host id in the
  path: the host names itself by the subject of the boot JWT it presents.
  That JWT stays an `Authorization: Bearer` credential, which the control
  plane's resolver recognises as a host principal next to session cookies
  and personal access tokens, rather than a header of its own that would
  be frozen into every installed runner. **Key rotation leaves the
  runner** until the link can carry it: the register route redeems
  registration tokens and cannot rotate a key, and `design/runner/runner-install-and-update.md` §3 already places
  rotation on an authenticated link. Recorded in `design/foundations/protocol.md`, `design/foundations/control-plane.md` and
  `apps/runner`'s pairing client.
- 2026-09-19: **a project is the body of work a session belongs to**, and the
  layout gains a level. `design/foundations/control-plane.md`'s data model lists `projects` and says a session
  belongs to one; `archive/workspace-layout.md`'s §1 is superseded at the top by
  `workspaces/<organization.slug>/projects/<project.slug>/{repos,sessions}`,
  because a session may check out several repositories and the old tree had
  nowhere to put the second one. `archive/workspace-layout.md`'s collision rule is unchanged and now names
  the project's directory: the repository's own name, or `<owner>--<repo>` when
  another repository already holds it, then `<owner>--<repo>-<githubRepoId>`,
  which is where a rejected random suffix used to be — every candidate is
  derived from the repository, so a directory can always be read back to what
  created it. A project is created by the first session that needs one, found
  again by GitHub's repository id (unique per workspace, and the conflict target
  of the create), and its slug is immutable because it is a directory name on
  every host holding it.
- 2026-09-19: the **`github/` module is built** and `design/foundations/control-plane.md` gains the section that
  says so: six routes, one `github_installation` table, no repository table,
  and `RepositoryAccessPort` as the only thing the module exports. Two
  decisions tightened while writing it. A claim is what a workspace **holds**,
  not what it once touched: `githubInstallationId` is unique among live rows
  only, so a disconnected installation keeps its history and frees the number,
  and `GITHUB_003` means "another workspace holds this" rather than "somebody
  once connected it". And the minted repository token is **never cached** —
  GitHub gives it an hour and the runner holds it for that hour, so minting
  live is what makes "a repository removed from the installation stops working
  on the next mint" true rather than true-after-a-TTL. `github_app` is on the
  client capability subset, because a console cannot otherwise tell "you have
  not connected yet" from "this deployment has no App".
- 2026-09-19: **a host belongs to a person, and workspaces borrow it.**
  `design/foundations/auth.md` said a host row carries the workspace id; it now carries
  `ownerUserId` and no workspace id, the way Better Auth hangs `session`
  and `account` off `user`. The case that decides it is one person with a
  personal and a company workspace on one laptop: per-workspace, that
  machine is paired twice, runs two runners with two keys, and the second
  install has to invent a second `~/oppenheimer-ai`; per-person it is
  paired once and either workspace runs sessions on it. It is also the
  honest reading of the machine: a session there has full access to it
  (F10), runs under its owner's Unix account, and spends the agent login
  in that person's home directory. The tenant boundary does not
  disappear, it moves down: a session carries the workspace, and the host
  it names must be one its creator owns or holds a grant on. `design/foundations/auth.md`'s open
  question 2 is **decided** with it — the pairing token is bound to the
  user who minted it, and the host it creates is theirs. Recorded in `design/foundations/auth.md`,
  `design/foundations/control-plane.md`, `design/runner/runner-install-and-update.md` and `apps/api/src/hosts/`. A host's key is a **column on the host
  row** rather than a `host_keys` table, and the retired key joins it as a
  second column when rotation arrives on the link: rotation needs exactly
  two keys, never N, and every runner boot reads them.
- 2026-09-20: the host's boot assertion becomes a **contributed credential
  kind**: `apps/api/src/hosts` spreads
  `AuthModule.contributeCredentials([HostCredentialResolver])` into its own
  providers and is no longer `@Global`, so the auth kernel recognises a machine
  without importing `hosts`. The kind's *shape* stays kernel vocabulary —
  `ScopeContext` gains a `host` variant with no owner and no scopes, because the
  guards read it — and nothing about what a host may do changed. Recorded in `design/foundations/auth.md`
  and `apps/api/src/hosts/application/host-credential.resolver.ts`.
- 2026-09-19: **the stored lifecycle answers "is this work finished", not "is a
  process running".** `starting | open | failed | resolved` is the fold of a
  session's log; stopping a session leaves it `open` with a `stoppedAt`, and
  `resolved` is terminal. The derived group the sidebar shows is a **function of
  the row** — the agent's last observation, when it entered that state and the
  report hashes are folded columns, like `state` — because a listing cannot walk a
  log per row, and because a group computed from inputs the log never recorded is a
  group a caller can fake.
- 2026-09-19: **stopping is a decision, restarting and closing are requests.** The
  control plane will not dispatch a stopped session again, so the stop is the fact.
  Restarting and closing need work on the host that can refuse — closing pushes
  every branch and will not remove a dirty worktree unless the caller accepted the
  loss — so the API records the request and the host's own `session.restarted` or
  `session.closed` is what moves the row. A control plane that resolved a session
  itself would make the tombstone permanent before anybody had looked at the
  worktrees.
- 2026-09-19: **a session's name is part of the fold**, which is what makes "a
  model-derived title never overwrites a name a person typed" a rule a replay goes
  through rather than a check somebody has to remember. Naming is a **capability**,
  defaulting to `none`: with no provider configured a session keeps its minted slug,
  and the startup log is what says so.
- 2026-09-19: **archiving a project fails closed.** "Is any session still open in
  this project" is a question only the module that owns sessions can answer, so it
  answers it through a port that module registers; with nothing registered the
  archive refuses rather than assuming the answer it would prefer on a destructive
  path. An archived project is a tombstone on the create path too — no session can
  be started in one — and the archive and a create serialise on the project row, so
  they cannot both win.
- 2026-09-20: **the composer rework** (design sync in PR #30). The agent
  chip leaves the scope row; the composer's foot reads scope of action,
  then engine: attach and a permission level (ask / approve for me / full
  access, the last in a warning tone) on the left, the agent-and-model
  button (harness first, then its models, with a search), a five-stop
  effort slider in a popover, dictation and send on the right. Codex now
  carries the OpenAI mark. The design system grew `ComposerToolButton`,
  `AgentModelSelect`, `EffortSlider` / `EffortPicker` and `PermissionMenu`
  (`design/console/screens.md`).
- 2026-09-21: the first-run flow is **wired and reachable**. Sign-up
  opens `/onboarding/workspace` rather than the console, step 2 claims
  the workspace the hook provisioned (renaming it; creating only for an
  account that has none), and the gate off the step is whether the
  address has been claimed rather than whether a workspace exists (`design/foundations/auth.md`).
  Connect GitHub and Add host are both skippable, so a deployment with
  no GitHub App and no runner release can still finish — which also
  makes Ready's "not connected" and "no host yet" rows reachable rather
  than unreachable copy. The console builds its GitHub install link from
  `github_app_install_url` on `GET /health/capabilities`; the browser
  keeps no copy of the App slug.
- 2026-09-21: **the console is one screen.** The sidebar is the
  navigation — New session, the session list, the account menu — and the
  pane beside it is a route: the composer, a terminal, the provisioning
  steps, a closed session, or a 404 that keeps the sidebar; with nothing
  open it is the composer (changed 2026-09-27, below). The starter's chrome went with it: no 56px bar over the pane,
  no ⌘K palette, and no Settings or Profile page — those screens and
  their features were deleted rather than left unnavigated, and
  appearance and language moved into the account menu, which is where
  the frames put them. The shell learned two things to make this the
  console's shape without changing the control plane's: `chrome={false}`
  and a per-route `pane` (`measure` or `full`, so a terminal gets the
  whole content area). Hosts are paired in onboarding until the settings
  drawer arrives (`design/console/screens.md`).
- 2026-09-21: **the New session screen's controls get API fields**, in
  the four notes that own them (`design/foundations/protocol.md`, `design/runner/runner.md`, `design/foundations/control-plane.md`, `design/console/screens.md`) rather than a note of
  their own. The composer's foot row sets a model, a permission level and
  an effort, and the composer itself is the session's first task, so
  `POST /sessions` and `session.create` both grow `launch` and `prompt`
  (`design/foundations/control-plane.md`, `design/foundations/protocol.md`). One of those changes `design/foundations/api-modules-and-data-model.md`: the launch is **folded into
  columns** on `work_session` rather than living only in the log — the
  promotion `design/foundations/api-modules-and-data-model.md` said would be "a replay, not a backfill" — because
  `restart` has to relaunch a session the way it was launched and would
  otherwise walk its log to find out. The flag strings each permission
  level and effort stop maps to are catalog data beside `command`, read
  off each CLI's own `--help` at implementation time rather than written
  from memory. **The first task is a launch option, not something typed
  at a running process**: the runner appends it to the agent's argv,
  which both CLIs document as a trailing positional, so there is no
  "the TUI is ready" moment to race with (`design/runner/runner.md` §5). Exactly one end writes
  `prompt.first` — the control plane when the composer supplied a task,
  the runner off the transcript when it did not — so the two writers
  never need a shared key (`design/runner/runner.md` §7). The namer gains an
  `openai-compatible` provider — one adapter for Groq, Together, vLLM,
  Ollama and the rest — so a session is named by a fast open-weights
  model, never on the critical path of creating it. `design/console/screens.md`'s first open
  question, how a session is named, is closed by the same change.
- 2026-09-22: **Add host is armed on a registered host, not an online
  one** (`design/console/screens.md`). The dialog picks the machine a session will run on, and
  the control plane already records a session against a host whose
  runner is still coming up — that is what the create response's
  `host_offline` hint and the chip's offline rows mean (`design/foundations/protocol.md`, `design/foundations/control-plane.md`). The
  onboarding step keeps waiting for `online`, because a first-run flow
  that ends on a machine which never came up has claimed something the
  console cannot use. The step's capability card (✓ git, ✓ tmux) stays
  on the artboard until the wire carries a host's tools: the status row
  says the runner is connected, or that it is still coming up, and
  nothing more.
- 2026-09-22: **shown-once covers the whole first-run flow**, not only
  the step that names the workspace (`design/foundations/auth.md`). The landing could be re-opened
  by pressing Back out of the console, so an account that finished days
  ago was congratulated again on a walk it had no way to re-take. Ready
  and Add host now ask whether the navigation *is* the walk rather than
  whether the account is finished, which every arrival there is. Add
  host could not be gated while it was also the console's pairing
  screen; the dialog above took that job, so the step went back to
  first-run's. Connect GitHub stays ungated: New session's repository
  chip still sends a finished account to it to install the App.
- 2026-09-22: **the engine button offers each harness's models by name,
  from a pinned seed.** Claude Code's three aliases under generic labels
  ("Claude Opus") and Codex's empty list are both gone: the catalog now
  carries one row per model the CLI documents, keyed by the model's full
  name. A versioned label over an alias that moves under it is the pair
  that drifts apart silently, and this is the list a reader chooses
  from; a pinned name can only go stale in the open. The roster itself
  lives in `CODING_AGENTS` and nowhere else — `design/console/screens.md` says "the harness's
  own", and open question 6 (the probe) is what the pinning makes more
  worth answering. Two console decisions came with it: the composer's
  menus are **denser than the sidebar's**, which the design system owns
  as a density on the parts rather than as measurements in the two
  menus; and a scope chip whose list has not arrived is **loading, not
  disabled** — pending says so, settled-and-empty offers the chip's foot
  action, and greying out is reserved for a chip the screen forbids,
  which is what made New session read as switched off on a cold open.
- 2026-09-23: **the agent's prompt sits on the pane's last rows**, the
  way a chat composer does, instead of under the banner with the pane
  blank below it. There is still no prompt row of ours (it gave the pane
  two carets). A full screen, or a reader scrolled back, stays where it
  is (`design/console/screens.md`). The same change names the console's keymap in `design/console/screens.md`, and moves
  resize coalescing to the console at 50 ms, with the runner applying
  each size as it arrives (`design/runner/runner.md` §5, §7).
- 2026-09-23: **multi-host behaviour is proved through the real register
  path, in the cheapest place that is honest about it.** A test that needs a
  host pairs one the way a user does — mint, `runner register`, the link —
  rather than writing a host row, and it runs in the lowest tier that can
  prove the property: containers for pairing, routing, link loss and
  adoption; a real OS only for what a container cannot fake (`design/runner/runner-install-and-update.md`'s service
  units, linger, the signed swap; `design/foundations/step-one-spike.md`'s gate). Recorded in `design/foundations/api-implementation-plan.md`, slice 6.
- 2026-09-23: the provisioning pane draws the host's own steps, from
  `session.step` on the log (`design/foundations/protocol.md`, `design/console/screens.md`).
- 2026-09-23: **a session is one repository in the MVP** (#56). 2026-09-19's
  several repositories per session is deferred to the runner slice that
  makes several worktrees (`design/foundations/api-implementation-plan.md`'s R3): the runner makes one, and a session
  that asked for two was accepted, refused by the host and left spinning.
  The create body takes at most one checkout, adding a second is
  `SESSIONS_010`, and the composer's chip holds one (`design/foundations/scope.md`, `design/console/screens.md`, `design/foundations/api-modules-and-data-model.md`). With
  it, a runner's refusal of a session command is recorded on the
  session's log instead of dropped, so a start the host refuses fails
  visibly (`design/foundations/control-plane.md`).
- 2026-09-23: **a session is named by a model if it is quick, by its prompt's
  own words if not, and create waits for the name** (`design/foundations/control-plane.md`, "A session is named
  from its first prompt").
- 2026-09-24: **OpenCode and the blank terminal join the catalog, and Opus
  5.5 is the Claude default** (`design/foundations/scope.md`, `design/foundations/protocol.md`, `design/runner/runner.md`, `design/console/screens.md`). Four agents launch, not
  one plus placeholders (`design/foundations/scope.md`); `session.create` names any of the four and
  carries no permission level for the blank terminal (`design/foundations/protocol.md`); a permission
  level is one object of argv and environment, which is how OpenCode's
  `OPENCODE_PERMISSION` reaches window 0 only, the login allowlist is
  generated per agent from the catalog, and the host probe lists
  `codex` and `opencode` (`design/runner/runner.md` §5, §9, §10); the composer table and the
  hide-and-do-not-send rule are `design/console/screens.md`'s. The model seed follows Synara's
  model table and Orca's pricing table.
- 2026-09-24: **a pasted or dropped image reaches the agent**: the console
  uploads it, and the runner writes it outside the worktree and pastes its
  path into the prompt (`design/foundations/protocol.md`, `design/runner/runner.md` §11, `design/console/screens.md`).
- 2026-09-24: **connecting a host is hardened** (`design/foundations/protocol.md`, `design/runner/runner.md`, `design/foundations/control-plane.md`, `design/console/screens.md`, `design/runner/runner-install-and-update.md`).
  - An unpaired host is **terminal**: it gets no link, loses the one it
    has, and its runner stops dialling rather than retrying forever.
  - Uninstall is **refused while the runner's sessions run**, as `design/runner/runner-install-and-update.md` §4
    promised; ending them is an explicit `--force`.
  - The registration token is **not an argument** of anything the runner
    or the installer runs.
  - The installer **asks before installing anything**, on the terminal,
    and stops before the token is spent when a tool is missing; this
    replaces `design/runner/runner-install-and-update.md` §2.6's "decline and carry on".
  - A machine that **looks temporary is refused** unless the person says
    otherwise.
  - A person holds **a small number of unspent tokens**, and the owner is
    **told when a machine pairs**.
  - First install stays **trust-on-first-use**: the digest on screen is
    the check, and signature checks begin at the first self-update (F26a).
  - Key rotation stays with the link, as 2026-09-19 decided; the release
    manifest's lack of an expiry is an accepted risk (`design/runner/runner-install-and-update.md` §7).
- 2026-09-25: **Grok joins the catalog** (`design/foundations/scope.md`, `design/foundations/protocol.md`, `design/runner/runner.md`, `design/console/screens.md`): one more row in
  `CODING_AGENTS`, defaulting to Grok 4.6 because that is its CLI's default,
  with a screen manifest that is provisional until a soak. A session for an
  agent the host's runner never probed is refused at create rather than
  failed at launch, so a new row needs no protocol bump (`design/foundations/protocol.md`).
- 2026-09-26: **the project is on the console** (the MVP's twelfth note, reversing `design/foundations/api-modules-and-data-model.md`'s "the MVP
  never shows a project chip"). New session is the export's tabbed
  composer with a project chip first, whose foot row makes a project in a
  dialog: a name, default repositories with a base branch each, a default
  host and a default agent, which prefill the other chips. The API grows
  `POST /projects`, the two defaults and a `project_repository` table; a
  project made in the dialog has no origin, so the auto-created path for
  callers that send only checkouts is unchanged. The grouped sidebar and
  the row menu are the next slice. (The MVP's twelfth note was folded into `design/console/screens.md` and
  `design/foundations/api-modules-and-data-model.md` and deleted the same day; the entries below changed most of it.)
- 2026-09-26: **a session's paths keep the project that created it.** A
  session moves between projects (`POST /sessions/{id}/move`, one
  `session.moved` event the row folds, `design/foundations/control-plane.md`), and its worktree and branch do
  not: `work_session.projectSlug` snapshots the directory name at request,
  and every later launch reads it from the row rather than from the project
  the session is in now. (Reversed the same day: the layout lost its
  project level, so a move touches nothing on disk and there is no slug to
  keep; see the entry on projects as metadata below.)
- 2026-09-26: **Settings is a page, not a drawer.** The export draws it
  beside the console, opened from the account menu: `/settings` with
  Profile and Hosts as sections, Add host opening the console's one
  pairing page with `?from=settings`. It goes through the console's guard
  and no-workspace redirect and draws its own chrome. The drawer `design/console/screens.md`
  described for hosts is gone; the host card's rows come with the hosts
  slice (`design/console/screens.md`).
- 2026-09-26: the version-1 frames gained a Settings page with a Hosts
  section, and the hosts backend is designed against it (`design/runner/hosts-settings.md`). A host
  read now carries a derived `status` and the count of sessions running
  on it; `GET /hosts` leaves unpaired hosts out unless asked; removing a
  host stops the sessions running on it, where unpairing used to leave
  them `open`; `GET /hosts/pairing/{id}`, listed in `design/foundations/api-modules-and-data-model.md`, is built and
  returns the host the token paired; the runner reports its CPU count.
- 2026-09-26: host metadata moves off the `host` row (`design/runner/host-metadata.md`). What the
  machine is goes to `host_inventory` (written only when its facts
  change), whether it is there to `host_presence` (one narrow row
  rewritten per heartbeat), where it connects from to `host_network`
  (public addresses as the API saw them, kept 90 days), and what changed
  to `host_event` (append-only, 180 days). Heartbeat history is
  deliberately not stored. `host` keeps its old columns until the code
  switches over (expand, switch, contract).
- 2026-09-26: `design/runner/host-metadata.md`'s two open questions are settled. Geography comes from
  DB-IP Lite (free, no account), and the owner is emailed about a new
  network only when the host's country or ASN changes.
- 2026-09-26: **Add host from Settings stays in Settings.** It opens the
  Add a host page at `/settings/hosts/new`, inside the Settings frame with
  its Back, as the frame draws it — not a dialog, and no longer the
  console's page with `?from=settings`. The console keeps `/hosts/new`;
  both mount the one screen. Copy host ID is left out of the host menu
  for now (`design/runner/hosts-settings.md`).
- 2026-09-26: `design/runner/hosts-settings.md`'s first open question is settled: the host card's
  location slot, drawn as "eu-west" / "local", shows the city and country
  code of the host's connecting address from DB-IP Lite (`design/runner/host-metadata.md`).
- 2026-09-26: **a project is a saved scope a person creates, and metadata
  only** (`design/foundations/scope.md`, `design/foundations/protocol.md`, `design/runner/runner.md`, `design/foundations/control-plane.md`, `design/console/screens.md`, `design/foundations/api-modules-and-data-model.md`, `design/foundations/api-implementation-plan.md`). It holds repositories (each on a base,
  offered by default or not) and a default host and agent; none is
  auto-created, and a session that names no project is listed in the
  workspace's **Unassigned** project, which cannot be renamed or archived.
  Nothing on a host is named after a project — the layout is
  `workspaces/<org>/{repos,sessions}` and the branch `oppenheimer/<session>`
  — so moving a session to any project is a label change, with no rule about
  its repositories (`SESSIONS_018` retired). `work_session.projectSlug` goes
  with the project level. The console is the evening export's: the grouped
  sidebar with Unassigned first, the project page, Move to any project. A
  session checks out any repositories, usually one.
- 2026-09-26: **the automations routes exist ahead of their API**, so the
  rail is whole; automations themselves stay after the MVP (`design/foundations/scope.md`, `design/automations/automations.md`).
- 2026-09-27: **the automations sidebar leaves out Unassigned**: an
  automation is set up for a project, and Unassigned only holds the
  sessions that name none (`design/automations/automations.md`).
- 2026-09-27: Settings → Profile is specified in `design/console/screens.md`; credential writes
  (password, email, devices, deleting the account) are session-only (`design/foundations/auth.md`).
- 2026-09-27: **a session checks out exactly one repository in the MVP.** A
  session with none was accepted, then refused by the host at launch
  (`SESS_002`) and shown as failed. The create body now takes one checkout,
  no fewer, and the console's composer stays disabled until a repository is
  picked. A session with no git returns when a runner can make one (`design/foundations/scope.md`, `design/foundations/api-modules-and-data-model.md`).
- 2026-09-27: **nothing open is New session**: the console lands on
  `/sessions/new`, and `/sessions` redirects there, instead of a "no
  sessions open" pane (`design/console/screens.md`).
- 2026-09-27: **New project, Project settings, the console's Add a host
  and the automation editor are dialogs over the console again**, as the
  2026-09-27 export draws them; the `_editor` pages of 2026-09-26 are
  gone. Settings keeps its Add a host page. Add a host copies first —
  Copy install command, Copy agent prompt — and shows the instruction
  behind an Inspect fold, in the console and in onboarding; the
  automation editor holds its Task step alone until the API names a
  trigger (`design/console/screens.md`, `design/automations/automations.md`).
- 2026-09-27: organization routes are authorized in the organization they name (`design/foundations/auth.md`).
- 2026-09-27: **automations move into the MVP** (`design/foundations/scope.md`, `design/automations/automations-architecture.md`). A run is a
  headless session for any agent in the catalog, translated in the API;
  `sessions/` owns execution (`session_turn`) and `automations/` only the
  firing (`automation_run`); a run acts as its owner; external events go
  through a provider-neutral `inbound-events/` hub; schedules are rows
  fired by a one-minute tick; guards and limits are configurable at three
  levels. `design/automations/automations.md`'s open data-model question is closed.
- 2026-09-28: **the per-host cap counts live runs, not headless turns**,
  since runs are interactive sessions until the headless drive (slice 2);
  a run whose first turn ended holds no place, one past the run limit is
  stopped, and the disk floor defers. **A run opens at
  `/automations/$automationId/sessions/$sessionId`**, the session pane
  with the automations list kept (`design/console/screens.md`, `design/automations/automations.md`, `design/automations/automations-architecture.md`).
- 2026-09-28: `design/runner/runner.md` §5's store was a `git clone --bare` refreshed by
  fetching every branch. It is blobless with no working tree, a create
  fetches only the ref its worktree is made from, and each repository
  keeps one spare worktree checked out ahead of the next create (`design/runner/runner.md`).
- 2026-09-28: **Settings is two sliders, not a cog** (`design/console/screens.md`). The
  version-1 export's `settings` glyph is lucide's `settings-2`, so the
  account menu's link and a project header's action both draw it, and
  `design/console/screens.md`'s "cog" is gone. `design/console/screens.md` now keeps the glyph map: folder for a project,
  an arrow out for a foot action that opens another site, `Callout` and
  the Auto shield kept against the export, with the reasons.
- 2026-09-28: **The GitHub App install redirect carries a console-minted
  state** (`design/foundations/control-plane.md`, `design/console/screens.md`). An addition, not a reversal: `POST /installations`
  now requires the single-use `state` that `POST
  /installations/install-state` minted for the caller in the workspace,
  so a forwarded callback can no longer connect someone else's
  installation (`GITHUB_011`). Both install entry points mint on click;
  `github_app_install_url` stays as the capability that says an App
  exists. The first-run walk rides as the state's prefix,
  `first-run.<nonce>`.
- 2026-09-29: **Effort is each CLI's own levels, per model** (`design/foundations/protocol.md`, `design/runner/runner.md`,
  `design/foundations/control-plane.md`, `design/console/screens.md`). The slider was five product stops that each agent mapped
  onto its flag, which put "Medium" on a Claude Code launch of `--effort
  high` and sent Codex a `minimal` no model takes. The catalog now spells
  effort once per agent and lists each model's levels and default; the
  slider draws those, starts on the default and sends nothing until
  moved, and OpenCode takes a level as the model's variant.
- 2026-09-30: **The session grid's line height is 1.3** (`design/console/screens.md`). A departure
  from the export's 1.55 and from the earlier xterm value of 1: xterm
  stretches block and box glyphs to its cell, so 1.55 elongated Claude
  Code's mark and 1 packed a turn. The HTML terminal keeps 1.55.
- 2026-09-30: **The reader's messages in the session grid are drawn as the
  export's bubble** (`design/console/screens.md`). Found by Claude Code's own user-message background
  and pointer, repainted in the terminal's ramp, with the tint laid over the
  grid; the input row stays the agent's own.
- 2026-09-30: **The dark session terminal is the artboard's `#1a1a1c`, frame
  included** (`design/console/screens.md`). It had been set to the canvas (`#121213`) because the
  lighter terminal read as a slab on a darker page; the artboard paints the
  session's frame in the terminal colour too, so the console now does the same
  and matches it.
- 2026-09-30: **The terminal answers the line, word and select-all chords
  a desktop terminal does, and Ctrl+Shift+C copies off the Mac** (`design/console/screens.md`).
- 2026-10-01: **`session.started` means the session has a terminal, not that
  its agent is up** (`design/foundations/protocol.md`, `design/runner/runner.md`). The host builds the tmux session before it
  clones, so the pane exists about thirty milliseconds in and the clone, the
  worktree and the agent follow it. The console attaches on this, which puts
  the reader in the terminal while the repository is still arriving; the
  `agent` step is what says the agent was launched. The terminal is a stage
  like the others but has no step on the wire — the stepper stays
  `host/clone/worktree/agent`.
- 2026-10-01: **An attach is served while its create is still running, and is
  the only command that does not use the session's lane** (`design/foundations/protocol.md`, `design/runner/runner.md`). It needs
  the tmux name and nothing else. Queued behind the create it sat out the
  clone and the agent launch — the cost that building the terminal first
  exists to remove — so it waits on the session's own terminal instead.
  Everything else still waits for the create to land: a stop sent during a
  create is answered after it, which is what keeps stop, list and unpair
  seeing one consistent set of sessions.
- 2026-10-01: **A session's worktree lives in a hidden directory**
  (`<repo>/.worktrees/<slug>`, `design/runner/runner.md`). Spotlight does not descend into a dotted
  directory, and a worktree is a whole checkout written at once: left
  visible it is indexed while the agent starts, and the agent's file reads
  queue behind the scan. Two worktrees of the same commit in one parent, run
  interleaved: `wt` 30.2s, `.wt` 5.7s, `wt2` 31.5s to the agent's first
  token. `.metadata_never_index` at the workspaces root does not work —
  `mdls` still returns indexed metadata underneath it.
- 2026-10-01: **One session's row polls faster than the session list while it
  is starting** (`design/console/screens.md`). The list keeps one pace; the row a reader is watching
  opens at 300ms and settles to 2s after 3s. The opening phase belongs to the
  row and not the list because its clock is kept per query and the list is one
  query for every session — a second session started during the first one's
  clone would otherwise inherit the first one's settled tick.
- 2026-10-02: **A host gets the repository ready while New session is still
  being written** (`design/foundations/protocol.md`, `design/runner/runner.md`, `design/console/screens.md`). Picking a host and a repository sends
  `repository.prepare`: the store cloned or fetched and a spare worktree
  made, with a token minted for that repository and sealed into the command
  because no session exists to ask for one. Measured from the browser on a
  host that had never seen the repository, with ten seconds between the pick
  and Send: microsoft/vscode 32–34 s → 0.89–0.93 s, facebook/react 7.8 s →
  1.0–1.1 s to the agent's first screen (`research/session-boot-time.md`).
- 2026-10-02: **The first clone is shallow, and the history follows in the
  background** (`design/runner/runner.md` §5). A worktree needs the base's one commit, not the whole
  history: on microsoft/vscode the store is ready for a spare in 9.3 s
  instead of 25.8 s. The deepen ends at the same blobless store as before, so
  a session's `git log` and `blame` work as they did once it lands.
- 2026-10-04: **A session takes files, not only images** (`design/foundations/control-plane.md`, `design/foundations/protocol.md`, `design/runner/runner.md` §7, `design/console/screens.md`,
  `design/foundations/security-checklist.md`). Images, PDF and UTF-8 text, one allowlist judged by the bytes at the
  API and again on the host; text is text only when it is valid UTF-8 with
  no control bytes and opens neither with `#!` nor as HTML, SVG or XML.
  Executables, archives and scripts are refused whatever they are called,
  and the runner names every file `<id><extension from the table>`. The
  wire keeps its `image` names; a runner that takes more says so with
  `session.files`, and one that does not is sent images only.
- 2026-10-05: **Plan is in the MVP** (17–20). The export drew a third
  rail item: a board of tasks with goals over it, tasks that start or
  link sessions, and a month calendar. The owner decided it ships in the
  first version, absorbing what `roadmap.md` called 0.3 Kanban; Google
  Calendar is read-only first, personal events stay, only attaching a
  session moves a card, and Queued is a console label.
- 2026-10-05: **Plan ships live, as built** (`design/plan/plan.md` "As built"). No `plan`
  flag; no `GET /tasks/summary` (the board's read serves the counts); a
  session started from a task is a person's, linked with `started`; the
  calendar computes automation runs from the automations list; event
  times are wall-clock; archiving a project is not blocked by its tasks.
- 2026-10-06: **The shell draws every console page, on the export's
  grey.** A route names its measure, one of the export's widths; `full`
  is only the session terminal. The rule is
  `.agents/rules/frontend-architecture.md`, "The page frame is the
  shell's".
- 2026-10-06: **The console hears about changes from one event stream,
  and stands down the polls it covers** (`design/foundations/control-plane.md`, `design/console/screens.md`). `GET /v1/events` streams
  invalidations (`session.changed`, `host.changed`, `pairing.spent`,
  `automationRun.changed`) per workspace and per person over Redis
  pub/sub, published from the outbox after each commit. While a stream is
  live, the polls in `LIVE_POLL` whose facts it carries (sessions, their
  start steps, a pending pairing token) stand down, and they poll again the
  moment it drops; presence and a run's status keep polling. A stream ends
  when its replica's Redis subscriber connection closes, and every time one
  comes up, the first connect included, the reads it covers are refetched
  once. Behind the `workspace_event_stream` flag.
- 2026-10-08: **A session can be shared with a link** (`design/sessions/session-share-links.md`, `design/foundations/auth.md`, `design/foundations/protocol.md`). A link
  watches or types, and opens for anyone, any signed-in account, or the
  accounts it names by verified email. It acts as the member who made it,
  re-checked as their terminal is, so it never opens more than they could;
  read-only is held by the relay and by tmux (`session.attach` gains
  `readOnly`). The secret is stored as a digest and travels in the URL
  fragment and request bodies only.
- 2026-10-08: **A link that lets anyone type expires within seven days**
  (`design/sessions/session-share-links.md`). The API, the aggregate and a `CHECK` refuse a longer one, or one
  with no expiry; every other link may still live until revoked.
- 2026-10-11: **the terminal gets a direct path, and predicts what is
  typed** (`design/runner/direct-terminal-path.md`, `design/foundations/protocol.md`, `design/foundations/step-one-spike.md`). Every keystroke crossed the relay twice, so a
  reader beside their own host paid two round trips to the control plane.
  Built: the round trip is measured in the browser, and a character typed
  at the cursor, Backspace, Left and Right are drawn before the echo in an
  overlay, dropped the moment the host disagrees, behind the
  `terminal_typeahead` ops flag. Decided, not built: a WebRTC data channel
  per attachment from browser to runner, signalled over the attach socket
  and the link, opened after the relay path and falling back to it with a
  tmux repaint rather than a replay; the relay still admits every
  attachment, and on the direct path read-only is the runner's to hold.
  `design/foundations/protocol.md`'s "the browser never reaches the runner directly in the MVP" is
  superseded by `design/runner/direct-terminal-path.md`.
- 2026-10-11: **the direct terminal path is built, behind
  `terminal_direct_path`** (`design/runner/direct-terminal-path.md` "As built", `design/foundations/protocol.md`). Three points changed while
  building it, each marked in `design/runner/direct-terminal-path.md`: a path switch is a **byte offset** said
  on the control path, not a marker on the old one, because the link sends
  control frames ahead of queued PTY frames; the data channel is **binary
  only**, credit and resize staying on the attach socket; and a channel
  that closes sends the attachment **back to the link** with the tmux
  client repainted by `SIGWINCH`, not `refresh-client`, and without closing
  the attachment, which the browser would take as the session ending.
  No trickle ICE, no share-link direct paths yet, and ICE servers come from
  `RELAY_ICE_SERVERS` (empty: host candidates only) until the STUN
  responder exists.
- 2026-10-11: **the direct path's STUN is Cloudflare's** (`design/runner/direct-terminal-path.md`, open question
  1). The dev deployment sets `RELAY_ICE_SERVERS=stun:stun.cloudflare.com:3478`
  rather than run a responder of its own, which would need UDP 3478 published
  and so an exception to the rule that nothing on the server publishes a
  port. `design/runner/direct-terminal-path.md` said no third-party STUN by default; Cloudflare already carries
  every request through the tunnel, so it adds no party, and it is free.
- 2026-10-11: **Delete is optimistic, and a session gone from its host
  closes** (`design/console/screens.md`, `design/runner/runner.md`). The sidebar drops the row on the click and puts it
  back if the close cannot happen; the toast that the host was asked is
  gone. The runner answers a close or a restart for a session it holds no
  record of, one it closed already, or one whose worktree was deleted by
  hand with `session.closed` (a restart is still refused), so the row
  resolves rather than being stuck forever.
- 2026-10-13: `design/plan/plan-milestones-stats-accounts.md` plans Plan's second cut from the 2026-10-13 frame. The
  owner decided: goals are renamed milestones all the way down; blocked
  is a field on a task; token and cost stats are built now on headless
  turns; Stats ships without pull requests first; each Google account
  gets a colour and a toggle of its own, five at most. Who draws the
  Stats screen, this plan or the agents', is open.
- 2026-10-13: Plan's second cut is built (`design/plan/plan-milestones-stats-accounts.md` "As built"): milestones
  everywhere, the event log with versions and actors, blocked tasks, the
  Milestones and Stats views (Stats is Plan's own view, settled when the
  owner asked for the whole screen without the agents), several Google
  accounts. Tokens and cost wait on the runner's headless drive.
- 2026-10-13: **Sharing a session follows the `ShareSession` design** (`design/sessions/session-share-links.md`,
  `design/foundations/auth.md`, `design/runner/direct-terminal-path.md`). The bearer links of 2026-10-08 are replaced by one share per
  session at one stable address, `/s/<slug>`, which the dialog shows and
  copies every time: named people by verified email, or anyone signed in
  with the address. Nothing opens signed out. A link only watches; write
  access names people, lasts 24 hours at most, and is given only after the
  sharer ticks that they understand the guest acts as them. Lifetimes are
  1h, 8h, 24h, 7d or never. Share opens from a row's menu and the status
  line; the guest page is one bar and the terminal. Presence is not built.
  Existing links were dropped, and `SESSIONS_024` is retired.
- 2026-10-13: **Add a host is agent first**, in onboarding and in the
  console's dialog, as the 2026-10-13 export draws it: the agent prompt
  with Copy prompt, the command behind "Install manually instead", and a
  Connection list (Runner installed, Host connected) in place of the one
  status line. Tools on PATH waits for the wire to carry a host's tools.
  Settings keeps its page with both forms in one panel (`design/console/screens.md`).
- 2026-10-14: **A session runs in a new worktree or in a folder on the
  host** (`design/sessions/session-places.md`). The work folder is `~/oppenheimer/` by default and holds
  `<account-id>/<workspace-id>/{repos, agents, sessions}`, bare stores
  under `repos/`, a `.oppenheimer/` folder in every folder the runner
  made; the old `~/oppenheimer-ai/workspaces/<repo>/` layout is dropped
  without migration. A folder session's folder is the person's: nothing is
  cloned, nothing is written, closing it ends the terminal. The blank
  terminal is an agent in either place. New session opens on `auto` and
  remembers the permission level.
- 2026-10-14: **The first bot is a general one** (`design/bots/bots.md`): created blank,
  shaped by chat and settings, a headless turn per message on its home
  host. Inside the product it is a bot; the nav keeps Employees. No
  templates and no built-in bots yet, and no photos of people as avatars.
- 2026-10-15: **A bot's loop moved into Oppenheimer** on its provider's
  agent SDK, with owner-set tool permissions and bots that edit
  themselves; see [`bots.md`](https://github.com/JordiParraCrespo/oppenheimer/blob/5c71d94278d8ab969658b916f98a94995b22c899/product/design/bots/bots.md) "Decided".
- 2026-10-22: **a bot follows a session it delegated with a subscription** (`design/bots/bot-subscriptions.md`, issue #445): a `bot_subscription` row whose wakes are queued turns keyed once per task and state, re-reading the session as the owner. It changes `design/bots/bot-routines.md`'s "no watch table" for a bot's own sessions; `design/bots/bot-routines.md` §5's trigger stays for automations.
- 2026-10-25: **the Inbox starts minimal** (`design/console/inbox.md`): only what the system already knows, composed in the console from existing reads, nothing stored; agents posting into it, the message box to a general bot and Claude Code questions in the Inbox come later.
- 2026-10-26: **the Inbox stores your marks** (`design/console/inbox.md`): the 2026-10-26 export adds Mark as done, Deprioritize, Snooze and Delete on every row, so an `inbox_mark` row per item occurrence is kept, keyed so a new wait comes back; the items themselves are still not stored. Each item carries its project for the frame's project filter.
- 2026-10-26: **the Inbox is built in the console** (`design/console/inbox.md`, "As built"): a failed or stuck session is keyed by its lifecycle's change count rather than `observedSince`, which only a blocked agent has; the API reports both and a pull request row's head commit.
- 2026-10-29: **the Inbox moves into Plan and reads like mail** (`design/console/inbox.md`, "As built: the Inbox in Plan"): Plan's first section at `/plan/inbox`, no rail item, the console still lands on it; a list column with search and unread rows beside a reading pane with a toolbar; the visit's log and the greeting are gone.
- 2026-11-09: **the Inbox takes reports with pictures, and answers them** (`design/console/inbox.md`, "Reports"): a stored `inbox_report` that anything with an `inbox-reports:write` token posts, with up to four images; the owner answers in the card under `inbox:write`, and the sender reads the answer by asking. The first Inbox item that is stored.
- 2026-10-26: **a bot's chat queues what you write while it works and shows the room it has left** ([`bots.md`](https://github.com/JordiParraCrespo/oppenheimer/blob/5c71d94278d8ab969658b916f98a94995b22c899/product/design/bots/bots.md) §2): waiting messages over the composer with Remove, Edit and Send now, and the context meter with a ChatGPT sign-in's plan windows; the meter is no longer "not built yet".
- 2026-10-26: **bots show in the console's sections** (`design/bots/bots-in-sections.md`): a set of sections on the bot, chosen by its owner, the section's plus or the bot itself, lists it under a Bots heading in Sessions, Automations, Plan and Pull requests; Pull requests opens its chat in place. Not derived from permissions, which are not built yet.
- 2026-10-26: **a session checks out several repositories again, up to
  five** (`design/foundations/scope.md`). 2026-09-23's one repository per session (#56) is lifted:
  the runner makes one worktree per checkout on `session.create`, each in
  its own directory of the session folder (two repositories sharing a name
  take `<repo>` and `<owner>--<repo>`). The create body takes one to
  `MAX_SESSION_CHECKOUTS` (5) distinct repositories, the agent starts in
  the first unless `cwdGithubRepoId` names another. Adding one to a
  running session stays refused (`SESSIONS_010`, which keeps its code):
  the wire has no frame that adds a worktree to a live session, so the
  repositories are picked at create. A session with none
  is still refused (2026-09-27).
- 2026-10-26: **every section opens a bot's chat in place** (`design/bots/bots-in-sections.md`): Sessions, Automations and Plan too, under their own address and sidebar, not Employees as their frames link it.
- 2026-10-28: **the work folder's checkouts live in `.noindex` directories**
  (`design/sessions/session-places.md` §2): `repos.noindex/` and `sessions.noindex/`, layout version 3.
  2026-10-01's hidden `.worktrees/` was lost when sessions moved to the
  work folder, leaving only `.metadata_never_index`, which that entry had
  measured as not working; Spotlight skips a directory named `*.noindex`
  and everything under it. No migration: a session keeps the folder its
  state records, and a store left in `repos/` is cloned again on its next
  create.
- 2026-10-31: **the relay's critical path hardened** (`design/foundations/protocol.md`, `design/foundations/control-plane.md`, #556): a hello
  whose reconciliation fails closes the link with 1013 for a redial and a
  fresh hello, instead of being logged; the handshake answers 503, not 401, when
  the assertion's store is down; attach sockets are pinged like the link;
  a browser's `resize` and `credit` are held to a rate per attachment and a
  credit clamped; a lost pane's `session.stopped` is keyed by run and link
  epoch and written only while the row is still open and not stopped. The
  single API replica is written down as a known constraint (`design/foundations/control-plane.md`, open
  question 4).
- 2026-10-31: **the host proves itself on every direct channel** (`design/runner/peer-to-peer-and-the-host-proof.md`, `design/runner/direct-terminal-path.md`,
  `design/foundations/protocol.md`, `design/foundations/security-checklist.md` F30). Asked for: "as much p2p as possible … some handshake to make
  it more robust". `design/runner/direct-terminal-path.md` bound the data channel to the DTLS fingerprints in the
  signalling, which the control plane carries, so a compromised one could
  splice two DTLS sessions. Built: before a byte crosses a channel the host
  signs both fingerprints and the browser's nonce with its pairing key; the
  browser checks the signature against its own peer connection, pins the key
  per host on first use and refuses another; the runner moves output to the
  channel only on the browser's `ready`. The relay invites only a runner
  naming `attachment.direct.proof`, and names the host in `attached.direct`.
  `design/runner/peer-to-peer-and-the-host-proof.md` also orders what moves off the control plane next.
- 2026-10-31: **the host pin does not stop an active control plane that
  invents host ids** (`design/runner/peer-to-peer-and-the-host-proof.md`, corrected the same day after the pull request's
  security review). The pin is keyed by the host id the relay names, and an
  unseen id is first use, so a compromised control plane can name a fresh one
  and sit in the middle with a key of its own. `design/runner/peer-to-peer-and-the-host-proof.md` now says so, and its open
  question 4 asks how first use stops being automatic.
- 2026-11-04: **the runner is an app bundle on macOS** (`design/runner/runner-install-and-update.md` §2, §5; `design/runner/runner.md` open
  question 4). The bare binary with an ad-hoc signature, a new file per
  version, was a new program to macOS on every update, so every Mac asked
  for its permissions again. The macOS archive now carries
  `OppenheimerRunner.app`, signed with a Developer ID and notarized in CI,
  and the bundle that runs lives at one path an update swaps atomically.
- 2026-11-09: **Done keeps the past week** (`design/plan/plan-product.md` §2, its open question 2).
  Plan's Done column shows the tasks finished since local midnight seven
  days ago and folds the older ones under "Show *n* older" at its foot,
  Linear's "past week" display option. Nothing is archived: the header
  counts every done task, and archiving stays a later step.
- 2026-11-27: **the browser extension carries a cloud session's chat**
  ([Cloud agents](https://github.com/JordiParraCrespo/oppenheimer/blob/5c71d94278d8ab969658b916f98a94995b22c899/product/design/sessions/cloud-agents.md), "The chat through the
  extension"). The chat was kept only for the sessions the console launched,
  from the transcript their hook sends, with replies waiting for the turn to
  end (2026-11-07). The extension now carries every cloud session's chat
  from claude.ai's own log, the person's messages included, adopting a
  session started elsewhere, and posts console replies on claude.ai as the
  person.
- 2026-11-28: **a bot closes the sessions it finished with** (`design/bots/bots.md`
  §2 and §4.2's `close_session`). `close_session` was offered only for a
  failed session. The owner asked that bots hand heavy work to sessions and
  subagents, keeping their own context for the conversation, and clean up
  the sessions they opened once done: a session a bot started is now
  closed when its work is reported and nothing is left to come back to, and
  kept, with the reason said, while a review, unpushed work or a follow-up
  hangs on it. A bot may close only a session it started itself; until
  then any bot's session was closable by any bot.

- 2026-11-28: **the Inbox's reminder is timed from the turn's end, read or
  not** (`design/console/inbox.md`, "The timer starts when the session goes
  idle"). Since 2026-11-27 a session was an item only while its finished
  turn stayed unread; reading it, which happens within seconds of a turn
  ending while the session is on screen, stopped the count. Now every open
  session left at its prompt thirty minutes after a turn ended is listed
  until it goes back to work or is marked Done, timed from a stored
  `reportAt`.

- 2026-11-29: **a bot looks up local businesses on Google Places** (`design/bots/bots.md` §4.7, `places_search` and `place_details`, issue #1140). Until now a question like "when does this shop open" was answered from web search snippets. The branch is resolved by its address before any hours are read, and only for that branch; a date's special hours replace the usual ones inside the seven days Google dates them; generic typed hours (`PICKUP`) and a named service's hours are never given as each other's, and a named service's hours stay unknown until the operator's own page says them. Where to search is only what the person said or shared, never a device location.

- 2026-11-29: **a workspace's Google Places key lives in Settings, not in the deployment's environment** (`design/bots/bots.md` §4.7). The first build read one deployment key (`BOTS_GOOGLE_PLACES_KEY`); the owner asked for it in Settings. It is now a Model providers row like Groq's and ElevenLabs', a key sealed per workspace, so Google bills each workspace's own project and each key is its own rate-limit bucket. The eval prices the tools: about $0.044 a question at list price over its five kinds of question, and about 1,600 questions a month within Google's free calls.

- 2026-11-29: **bots never spend past Google's free Places calls** (`design/bots/bots.md` §4.7). The owner chose a hard cap at the free tier over a budget. Every Places call is counted before it is sent, per workspace, SKU and Google's Pacific billing month; one past the free calls is refused and the bot falls back to web search; Settings shows the month's count. It replaces the same day's "billed to the workspace's own project" with "kept within its free calls".
- 2026-11-29: **proposed: wakes leave the chat and wait for you** (`design/bots/quiet-wakes.md`, not built): in the quiet chat a wake's event (`session`, `pull_request`, `check_back`, `dream`, a loop's run, a goal going on) draws no line, while a loop or goal that stopped keeps its line, changing `design/bots/bot-subscriptions.md` §4's one line per wake; a `background` turn is held while the owner is in a conversation (2 minutes after the last answer, at most 10 from the wake), yields to an owner message while it has only read, and those waiting with the same rights run as one turn, changing `design/bots/bots.md` §4.6's one turn per wake; and a card beside the bot chat, after Synara's Environment card, holds Now, Activity, Watching, Routines and Recap.
- 2026-11-30: **the quiet chat and the activity panel are built ahead of the queue** (`design/bots/quiet-wakes.md` §5.1): the owner asked to see the proposal on the platform, so slices 1 and 3 came before slice 2, reading the chat's own conversation, the bot's follow-ups and its routines rather than a new activity read; Watching lists follow-ups only, and Recap waits for a stored recap. It changes §6's order (words, then the queue, then the card) and §5's new read and event, which wait until the feed needs more than the chat's window.
- 2026-11-30: **the activity panel is a full-height column, not a floating card** (`design/bots/quiet-wakes.md` §5.1): the owner, seeing it built, asked for Claude Code on the web's environment panel rather than Synara's card. It changes §5's card at the chat's top right: a 320px column with a hairline on its left, beside the chat in a wide window and over its right edge in a narrow one.
- 2026-12-04: **Interactive sessions get an API-equivalent cost from a price table we keep** (`design/analytics/analytics.md` §5): the owner wants to know what plan usage would cost at API prices, which no agent reports for a session in tmux, so `packages/shared` keeps `MODEL_PRICES` (input, output, cache read and 5-minute cache write per million tokens, each row with its source and date), a model missing from it is shown as "no price" and never guessed, and a headless turn's reported `costUsd` still wins where it exists. Replaces "cost is the reported `costUsd`, never computed from a price list" of `design/plan/plan-milestones-stats-accounts.md` §4 (2026-10-13) for every read: one `costOf` (reported, else the table, else no price) serves Analytics and Plan's Stats alike, so the two never disagree on a turn's cost.
- 2026-12-04: **Analytics, proposed** (`design/analytics/analytics.md`): at the owner's request, an Analytics rail item for attended and open time per session, task and project (attended: the tab visible and focused, with input within the person's idle threshold, 60 s by default, set in Settings → Profile), tokens by model and tool calls metered by the runner from every session's transcript whether or not a browser is attached (cumulative hourly buckets on `events.append` as `usage.reported`), and the plan's 5-hour and weekly share read from the agents' own limit reports and split among the sessions that worked by their cost. Built as five stacked pull requests.

- 2026-12-19: **The console's Pull requests section is removed** (`design/pull-requests/pull-requests.md`, `design/bots/bots-in-sections.md`). The owner does not use it and wanted no dead code left behind. Gone: the rail item and every `/pulls` route (queue, review deck, PR page, the bots' chat there), the For review list, the phone's Pull requests screen, the `pulls` bot section (a migration drops it from every bot), the PR brief, and the HTTP endpoints only those pages called. Kept: Analytics → GitHub and Settings → Watched repositories, which it counts from; the Inbox's PR cards (their Open button went, View on GitHub stays); and every query and command the bots use, review sessions included. Review sessions are now listed in Sessions, since For review was the only place they showed. The utility model writes session titles only, so saving it needs `bots:write` and `sessions:read`, no longer `pulls:read`.
- 2026-12-19: **Every bot tool is named for its area, and the tools that did one thing two ways are one** (`design/bots/bots.md` §4.2, `design/channels/mail.md`, issue #1352). `sessions_start` replaces `start_session`, `start_cloud_session` and `start_cloud_sessions`: a cloud session is the default for work on a repository, `where: host` (or a folder, an agent only a host runs, full access) puts it on a host, several sessions are several calls in one turn, each its own card, and `task_id` links the session to a plan task as the console's Link session does. `sessions_list` takes `list_sessions` and `search_sessions` (a `query` searches), `sessions_read` takes `read_session` and `read_session_transcript` (`from: transcript | log`, the transcript by default, the transcript's own start now `position`), `mail_send` takes `send_mail` and `send_draft` (`draft_id`), and `plan_watch` / `plan_unwatch` take the four project and milestone watches (`scope`). Rows stored under an old name move with migration `RenameBotTools`; a card whose input changed shape runs as its new tool through `currentToolCalls`.
- 2026-12-24: **Sentry gets no error message from the API** (`design/automations/sentry.md`, Loop 1): a message can quote a prompt, a provider's answer or a key, and no pattern tells those from other text, so an exception's, its causes', the event's and a breadcrumb's are withheld, with free text in extras. The type, the stack, the tags and the correlation id still go. Before, only fields with a secret's name were scrubbed.
- 2026-12-24: **A start that was asked to stop is not a failed update, and a rolled-back release waits for a person or a newer one** (`design/runner/runner-install-and-update.md` §5): every boot inside the health gate counted, so one restart in the first five minutes undid a good release, and now that a rolled-back release is skipped it would have stayed undone. A process ended by a signal takes its count back; a crash still counts. A person asking (`runner update --force`, Update runner) may try the release again. An update the control plane requires skips a pin as well as the quiet moment, but not a rollback.
- 2026-12-26: **The Inbox is permanent, with no flag to switch it off** (`design/console/inbox.md`, Decided 5): the owner asked for it to be made stable. The `inbox` release flag, on by default since 2026-10-26 and due on 2026-12-31, is removed: the rail always shows the item, `/inbox` always opens it, and the `/v1/inbox` routes ask only for their scopes. Targeting stored for the key is ignored, so a workspace that had switched the Inbox off sees it again.
- 2026-12-28: **The design notes are removed** (`product/design/`, 76 files): at the owner's word. How the product works is read from the code and from the `README.md`, `ARCHITECTURE.md` and `AGENTS.md` beside it, and a decision is a line here; a second description of the same behaviour had to be kept in step with every change. The notes stay in git history at `5c71d9427`, where the roadmap's links read them, those not built yet included. A new design is written in the pull request that builds it. Two rules only the notes stated moved to the deployment docs: the API runs as one replica (`apps/docs/docs/deployment/tier-1-cheap.md`), and the installer and releases belong on another origin than the control plane (`deploy/dev/README.md`).
- 2026-12-28: **A large API module is split into modules inside it** (`apps/api/ARCHITECTURE.md`, "The module contract"): `<module>/modules/<part>/`, one level deep, each a NestJS module with its own tables and exports. A part may import the module around it, never the reverse; what the outer one needs back is contributed at start (`BotsChatModule.contributeTools`). `bots-chat` starts with `places`; `sessions` is next. There is no `core` part: what is shared stays in the outer module.
- 2026-12-28: **The console's address opens on a landing page for someone signed out** (`apps/web/src/public/screens/landing/`): `/` used to send them to the sign-in form, which said nothing of what the product is. `/about`, whose copy still described the starter kit's team workspace, shows the same page to anyone. Signed in, `/` still opens the first list of the rail. The page states only what the user guide says is built, and shows it in screenshots of the console, taken on the local stack with example data. It is in English only.
- 2026-12-30: **What an agent did is drawn the same in a bot's chat and in a session's** (asked by the owner, who compared every tool in both and chose the bot's line): one line per call with one icon, one text size and one baseline, the command itself after "Ran", and only the word "failed" and its reason in red. It replaces the sessions' larger rows in a ruled card, their terminal box round an output and the numbered block in a bot's chat. A run of one kind says what it did ("Ran 3 commands") and a mix says "Used 4 tools", where a session used to count every kind. Thinking is a line of the same trace. A bot's call that is only waiting on a card reads "Asked to run", and one its host refused, was offline for or never answered, or that ended badly, says so with why, and says when it may have been done, where all of them used to read as done; the line that reports a call run after a yes on its card still says "Done" when its host refused it or never answered, and whatever a command's exit code. The phone app keeps its own drawing.

## The roadmap

- 2026-09-26: directory created with the order 0.2 Git/GitHub, 0.3
  Kanban, 0.4 Slack, 0.5 Mobile, 0.6 MCP/CLI/agent, 0.7 terminal and
  chat display.
- 2026-09-26: multi-account added, version not yet set.
- 2026-09-27: 0.2 gains a second document, the Pull requests area:
  a rail item with a rule-based queue (whose turn it is), saved views
  and analytics, algorithmic first with any agent help later.
- 2026-09-27: the owner set the Pull requests area's first cut to the
  simplest version: a PR list like Codex's plus a keyboard triage that
  always opens the next PR to review. Sections, views and analytics
  stay the direction, after it.
- 2026-09-27: PR classification (type, risk and effort, priority, area)
  is rules first, with TypeSafe's Jev only for what rules cannot read,
  gated by confidence, opt-in per workspace, and never reordering
  triage in 0.2 (`design/pull-requests/pull-requests.md` §8).
- 2026-09-28: analytics stays inside the Pull requests area for now
  (`design/pull-requests/pull-requests.md` §5); it becomes its own rail item, with PRs as
  one tab, once it covers sessions, agents, hosts or automations.
- 2026-10-05: version 1 of the Pull requests area is the queue with a
  summary on every PR, plus Analytics; lanes, auto-merge and prepared
  review sessions come after. Design handoff:
  `design/pull-requests/pull-requests-design-handoff.md`.
- 2026-10-05: the 2026-10-05 evening frames (`PullRequests.dc.html`) are
  the spec for the Pull requests area's first version, over the notes;
  the API plan is `design/pull-requests/pull-requests-api-plan.md`.
- 2026-10-14: voice added, version not yet set: dictation into the
  composers and the terminal, and a spoken session setup that fills the
  new-session form (never starts it on its own).
- 2026-10-14: voice has one mic, the composer's, which always dictates.
  Setting up a session from what was said is the sessions module's
  `POST /v1/sessions/proposals`, which takes any text, so the voice
  endpoint stays audio in and text out.
- 2026-10-16: voice transcribes on the workspace's ChatGPT sign-in
  (Settings → Model providers), through ChatGPT's dictation route, with
  an OpenAI-compatible key as the fallback. The route is undocumented;
  if it only answers clients posing as the Codex app, the fallback
  takes over.
- 2026-10-17: voice slice 1 built: dictation into New session's composer.
  The console records WAV itself, the route asks `sessions:write`, and the
  recorder stays in the sessions feature until a second surface needs it
  (`design/console/voice.md`, "Slice 1 as built").
- 2026-10-17: voice's providers are one `SpeechProvider` interface and an
  ordered list; the console reads `GET /v1/voice/status` instead of
  deciding availability itself (`design/console/voice.md`).
- 2026-10-22: channels added, version not yet set: a bot reachable on
  WhatsApp (a linked device of a number the owner has, as OpenClaw does
  it), Slack and email, each channel one implementation of one interface,
  libraries for the transports, no hosted bridge. 0.4 Slack becomes its
  Slack channel (`design/channels/channels.md`).
- 2026-10-22, in review: the WhatsApp socket is held by the runner on the
  owner's host, so its keys never leave it and the API holds no long-lived
  connection; email is polled. 0.4 now covers only sessions in Slack.
- 2026-10-22: cloud agents added, version not yet set: a Cloud place for
  sessions in Claude's, Codex's and Cursor's clouds, Cursor through its
  API, Claude and Codex through the runner on a host (`research/cloud-agents.md`).
- 2026-10-24: customers and routes added after channels.
- 2026-10-29: channels start with email, an address of the bot's own.
- 2026-10-29: mail added ahead of channels: bots work your own Gmail, drafts included, every send approved.
- 2026-10-26: Cursor's cloud agents landed ahead of a version, as a rail
  item of their own on the person's Cursor key ([Cloud agents](https://github.com/JordiParraCrespo/oppenheimer/blob/5c71d94278d8ab969658b916f98a94995b22c899/product/design/sessions/cloud-agents.md),
  "What landed"); Claude and Codex cloud keep their place in its order.
- 2026-10-27: Claude cloud built ahead of Cursor, at the owner's request: a
  `cloud` place started by the host's runner with `claude --cloud`, and its
  status reported by `apps/extension` from claude.ai (`design/sessions/cloud-agents.md`,
  `design/sessions/session-places.md` §7).
- 2026-10-28: both clouds kept, at the owner's request: Claude Code's
  (started by a host) and Cursor's (launched by the control plane, no host)
  are two kinds of the one `cloud` place; Grok's comes after them
  ([Cloud agents](https://github.com/JordiParraCrespo/oppenheimer/blob/5c71d94278d8ab969658b916f98a94995b22c899/product/design/sessions/cloud-agents.md), "Two kinds of cloud session").
- 2026-10-31: 0.7 gains a second document, [the chat's model and
  protocol](https://github.com/JordiParraCrespo/oppenheimer/blob/5c71d94278d8ab969658b916f98a94995b22c899/product/design/sessions/chat-protocol.md), with six slices drawn from a read of
  Codex and Grok.
- 2026-11-02: agent tools added (`design/sessions/agent-tools.md`), from the tools Claude
  Code has in its own cloud sessions: send a file, notify, wake on a pull
  request, wake later. Send a file built the same day.
- 2026-11-02: Sentry added: error reporting, and Sentry issues as a trigger
  source (`design/automations/sentry.md`); version not set.
- 2026-11-08: Telegram added (`design/channels/telegram.md`), OpenClaw's Bot API route on
  WhatsApp's gateway: a BotFather bot long-polled by the runner on a host,
  its token kept there, its chats read and answered by the owner's bots
  with WhatsApp's tools and per-chat send grant; slice 1 built the same day.
- 2026-11-09: Answering on Telegram and WhatsApp added
  (`design/channels/answering-on-telegram-and-whatsapp.md`), Telegram slice 3 and
  WhatsApp slice 4 in one design, ahead of their routine triggers, from
  OpenClaw and Hermes Agent.
- 2026-11-20: Slack for bots added (`design/channels/slack-for-bots.md`), Channels §7.2's
  Slack with one app per bot instead of one per workspace.
- 2026-11-28: **every Inbox card has Done** (`design/console/inbox.md`, "Done on every card"): a waiting session and a pending bot approval get Done on the dock, E and a swipe right like every other card; Done writes only the occurrence's mark (and still takes up a task an agent made), never answers or stops the source, and the dock and a notice say the agent keeps waiting. Reverses 2026-11-24's "no Done while something waits on an answer".
- 2026-11-28: A session's long messages reach a bot whole (`design/sessions/agent-tools.md` §8, `design/foundations/protocol.md`): a transcript answer stops at its size limit with a resume cursor that picks up at the exact character, instead of quoting 1,500 characters a part and losing a long page's middle; the runner sends a Claude Code text over the chat view's 24 KB cut in pieces the API joins before redacting.
- 2026-11-29: **a correction keeps its scope** (`design/bots/bots.md` §4.1, "A correction keeps its scope", #1148): a bot follows a one-off instruction ("keep it brief for today's meeting") without saving it, saves a standing one at the scope the person gave it, and lets a later explicit change replace it; the dream neither promotes a one-off nor lets a bot's newer inference undo what the person said. Refines 2026-11-06's "a correction above all". Prompts only.
- 2026-11-29: A Gmail watch can **follow items by state** (`design/channels/mail.md` §5, opt in with a trigger's `track`): on its first watch, a re-enable or a gap in its reads it searches its query over the last few days once (at most 50 mails) and tells the items' current states as one wake, never one per old mail; afterwards it wakes only on a changed state, so a reminder stays quiet and two shipments of one order stay apart. Every other watch still starts from now (2026-11-04).
- 2026-11-28: safety learned from Linq and dots texting
  (`design/channels/answering-on-telegram-and-whatsapp.md` §7): a late
  message wakes no turn, a bot does not write first into a chat that
  stopped answering, a contact's "stop" is kept, Settings marks those
  chats, and the owner's WhatsApp on a new phone is held until confirmed;
  an urgent `notify` also reaches the owner on a channel they chose
  (`design/bots/bots.md`).
- 2026-11-29: `web_fetch` finds in a page (`design/bots/bots.md`, the tools table): an optional literal `find` searches the whole text read, past the start the tool shows, and answers at most five passages with their headings; a page fetched without it answers exactly as before. Every turn offering it is told that search finds sources and the page verifies them, to take a detail from the source responsible for it, cite it, and call what it could not confirm unverified (`scripts/evals/bot-web-research`).
- 2026-11-29: **the owner's channel chat hears one line, then the outcome, and a correction replaces a stale answer** (`design/channels/answering-on-telegram-and-whatsapp.md` §4, issue #1147): a question answered without tools gets only its answer; work gets one acknowledgement before its first tool call (later steps stay in the console, a steer earns one more line); a message the work never took holds back that answer, and the next turn says with `[replaces]` whether its answer replaces it, else the held answer goes first; a quoted reply to an earlier message answers that message and steers nothing; a contact's turn never sends as it goes. A group's bot also keeps out of a question about it that one person answered for another (§6, slice 5).
- 2026-11-29: Bots sign in through the person and submit only on a card of their own (`design/bots/bots.md` §4.2, "Signing in and submitting", #1143): `use_browser`'s `handoff` shows the same profile at the same page in a window on the host until the person closes it; a ref is bound to the page state it was read from and to its control; a click on a consequential control is refused, and `submit_in_browser` (card-only, per call, every preset) presses it only while the page still shows the approved details as whole values (text or field values), reporting success only when the confirmation shows and never pressing twice. Replaces "stop at a sign-in" and "ask in the chat before anything that buys" in the browser prompt.
- 2026-11-29: A bot's promise to check back is a kept follow-up (`design/bots/bot-subscriptions.md` §7.4, #1150): `check_back` stores one row per condition, with a deadline, a rule for when the person hears and the last verified state; its checks go on from the existing check-back queue without the bot calling again, each reports unchanged, changed, done (with evidence) or unverified, an unchanged or unverified check stays quiet, a success is confirmed once, promising the same thing again answers where it stands, and the person or the bot can list and cancel it. Changes 2026-11-23's chains with "no table".
- 2026-11-29: **a recap is four plain sentences** (`design/bots/bots.md`, "A built-in catch-up"): what was done, where it stands, what waits on the person with a pick, the one next move, with no headings, bullets or status tags, in the bots' built-in `recap`, the runner's session note and the repository's `recap` skill (`recall`, the week's catch-up, keeps its longer brief); the repository's `ketchup` skill is folded into `recap` (`/recap all` is its queue view). Replaces 2026-11-08's capsule, threads and problems brief.
- 2026-11-29: **a routine's card says why it was quiet** (`design/bots/bot-routines.md` §7, issue #1144): the Routines tab shows the health of each Gmail account a routine watches (from one `gmail_watch_check` row per account the minute's poll already writes; disconnected, failing and a lost history are never drawn as "nothing changed"), and its recent runs with skips and their reason, each run's report (`quiet` or `replied`) and its Inbox notice (`sent` or `failed`) as separate fields, derived from what the turn kept. No log row per event, no stored mail, no extra scheduler, heartbeat or model turn.
- 2026-11-29: **Routines watch Slack channels** (`design/channels/slack-for-bots.md` §2a, `design/automations/automations-architecture.md` slice 5): a bot's routine runs on new messages in channels its own Slack app is in, optionally one author's, thread replies only when asked; membership and scopes checked on save (`AUTOMATIONS_016`) and again when a run starts (`slack_access`), and access lost (the app's token refused, disconnected or uninstalled, a channel left, archived or deleted) pauses the routines watching it (`slack_access_lost`), said on the Routines tab, and resuming checks again and moves the routine to the bot's app as it is now; unwatched channels kept nowhere; one run per message however often Slack retries; message text untrusted; a run posts nothing to Slack. DMs, edits, deletions, reactions, the app's own messages and mentions of it stay out.
- 2026-11-29: **the console's menus are a size down and as narrow as their labels** (`design/console/inbox.md`, "The switch"): 13px text on 30px rows, ChipSelect's density; the idle reminder switch reads "Idle reminder · 30 min", so the sessions filter menu is 230px wide again (it had grown to 360px).
- 2026-11-29: **an attachment's `attachment.closed` follows its frames** (`design/foundations/protocol.md`, "The runner's one writer sends frames in a fixed order", #1181): the runner's writer still sends control frames ahead of the attachments' queued frames, except an `attachment.closed`, which waits behind the frames its attachment already queued, so the control plane never forgets an attachment with its last bytes still in flight (a preview's large download stalled short of its end). No message changes.
- 2026-11-29: Bots read the official weather (`design/bots/bots.md` §4.7, `weather_forecast`): Spain first, from AEMET's public hourly forecast and CAP warnings rather than OpenData's REST API, which needs a key per deployment; every value keeps the interval AEMET gives it (an hour's precipitation is that hour to the next, as AEMET's hourly table states, not the hour before), and warnings stay apart from the forecast and are never "none" unless read and in reach.
- 2026-11-29: The weather follows the person, wherever they are (`design/bots/bots.md` §4.7, `weather_forecast`): the user travels, so the forecast is for where they will be, not a home country. Spain keeps AEMET's official forecast and warnings; anywhere else is MET Norway's model forecast, the place found with Open-Meteo's geocoding (free tiers, fine for a personal deployment), with warnings said as not connected rather than none. Extends the line above, which was Spain only.
- 2026-11-29: **Artifacts** added (`design/bots/artifacts.md`): a bot publishes a page (HTML or Markdown) with `publish_artifact` and replaces only its own; the workspace keeps up to 200, private, read from a new rail item. HTML runs only in the visuals frame (its own origin, sandboxed, network closed), never on the console's or the API's origin, which hands the page out only as JSON; Markdown through the console's renderer. Shared by a public link (`/a/<slug>`, 128 random bits, no account needed, the same sandbox), made by the person from the page or by a bot only on the person's yes on a card, and closed when a bot replaces the page; `artifact_sharing` turns links off, `artifacts` everything.
- 2026-11-29: An artifact is shared from a popover, not a dialog (`design/bots/artifacts.md`, Sharing): General access, **Only you** or **Anyone with the link**, opens or closes the link as it is picked, with Copy link at its foot; **Download** saves the page as written. No Export tab and no invite by email, as Orca has neither.
- 2026-11-29: An artifact's bar is Share and a ⋯ menu (`design/bots/artifacts.md`, Sharing): Download, then Delete apart in red, so the one action that cannot be undone is no longer a button beside Share; the popover's owner is a row of its own, avatar, name, full email and Owner.
- 2026-11-29: Bots are taught to make artifacts the way Claude Code is (`design/bots/artifacts.md`, Decided): `publish_artifact` says when (a page clearer than a reply, or work meant for others even when asked as a question, published unasked since it stays private; advice to act on now stays in the chat), and a built-in skill, `artifact-design`, read before the first page, says how (short title, the point first, theme colours only, a layout that holds on a phone, everything inline).
- 2026-11-29: One approval opens one artifact link (`design/bots/artifacts.md`, Sharing): the page keeps every approval whose share opened a link to it or got one already open, through Stop sharing, and the share write is conditioned on them, so an approved `share_artifact` the approvals queue runs again after the person stopped the link reopens nothing (`ARTIFACTS_004`). From Codex's review.
- 2026-11-29: Session titles and pull request briefs run on the workspace's choice (`design/foundations/control-plane.md`, "The model is the workspace's choice"; `design/pull-requests/pull-requests.md`, the brief): Settings → Model providers, Titles & briefs, picks Automatic (the server's `LLM_*`, as before), one of the workspace's own bot providers and a model (its credential, so its prompts and code reach only that provider), or Off (nothing is sent; titles from the prompt's words, the description in a brief's place). Replaces the deployment-only model for both.
- 2026-11-29: A host's preferences are chosen from the console (`design/runner/runner.md` §13, "A host's preferences"): Settings → Hosts, a host's Settings…, sets idle stop, agent updates, WhatsApp, Telegram, the device screen width and the release channel on the host's runner over the link (`host.settings.set`, gated on `host.preferences`); the runner saves them in `config.json` and restarts to apply them. A variable in the runner's environment still wins and is shown as set on the host. Replaces setting them only before `runner install`.
- 2026-11-29: **A bot starts a batch of cloud sessions on one card, side by side** (`design/bots/bots.md`, `start_cloud_sessions`): seven sessions asked for at once had been seven `start_cloud_session` calls, seven cards and up to seven one-minute waits in a row. `start_cloud_sessions` takes 2 to 10, checks every entry before its card, starts them all at once inside an approved call's minute, and answers a line each. The Claude engine also marks the bot's read-only tools `readOnlyHint`, so Claude Code may run a turn's lookups at once instead of one by one. `start_cloud_session` keeps its 60 s default wait: the batch, not a shorter wait, is what removes the queue. Both start a session through one path, so a wait cut short says the session was created rather than failed.
- 2026-11-30: **New session has a name field beside the project** (`design/console/screens.md`, New session): the owner wanted to name a session as they start it. Empty by default with a "Name (optional)" hint, so a session nobody names is still named from its conversation; a typed name is sent as the person's and never replaced. A pre-filled suggestion (the project and the date) was shown and not taken: it would count as the person's name and switch off naming from the conversation.
- 2026-11-30: **A session's name follows its conversation, at each doubling** (`design/foundations/control-plane.md`, "Then named again as the conversation goes on"): the owner found sessions hard to tell apart, their names stuck at what the first prompts said. A derived name is now written again each time the conversation doubles in length (or the agent opens a new one), from the person's first two and latest four prompts and the current name, which the model keeps when it still fits. Cloud sessions are renamed too, from the chat copy kept here, and an adopted claude.ai title counts as a model's, not the person's. Replaces renaming once, after the second prompt, on hosts only (2026-11-19). A name a person typed is still never replaced.
- 2026-11-30: **New session stays open as a tab** (`design/console/session-tabs.md` §2): its tab is kept, unlit, when the reader steps onto another tab, so the strip does not reflow between them; its close or the session it creates shuts it. Replaces the New session tab that was not kept (2026-11-24).
- 2026-11-30: **A task a bot works links to the bot's chat** (`design/plan/plan-product.md` §4, Worked by): the task dialog shows a Worked by row above Sessions, each bot that started one of the task's linked sessions with Open chat, which opens its chat inside Plan. Read off the sessions' `botId` (now in the session response), not an assignee on the task; the Sessions row stays, a bot's sessions marked with its face.
- 2026-11-30: **A session's bar no longer shows the task it is on** (`design/plan/plan-product.md` §4, `design/console/session-tabs.md` §3): the "Back to task" chip that led the bar, before a slash, is removed at the owner's request; it did not earn its place there. A session's tasks are read in Plan (the card's session line, the task dialog's Sessions row). `GET /tasks?sessionId=` stays for the API's other callers.
- 2026-11-30: **A task's Start session has New session's launch pickers** (`design/plan/plan-product.md`, Start session): the branch the worktree starts from, the permission level and the effort, the same chips as New session's foot row, which move into the web kit (`packages/frontend/web`, `launch`) so both dialogs draw one set, laid out as New session's foot row with the host and the place as one chip. Replaces Start session sending the base branch, Auto and the CLI's own effort with no picker. The worktree-or-folder choice stays New session's: Start session still offers No repository (the host's home) and no folder browser.
- 2026-11-29: Bots get a read-only `product_lookup` (`design/bots/bots.md` §4.7, #1141): exact-model, exact-variant offers verified from a retailer page's own structured data, Spain first, item price kept apart from the delivered total and the limit on the item price; a family price, a search snippet, stale, out-of-stock or unstated-stock offers are never verified offers. No checkout or price tracking.
- 2026-11-30: **A task's Start session opens in a folder on the host** (`design/plan/plan-product.md`, Start session): No repository becomes Folder on host and brings New session's folder chip and picker, shared through the web kit's `launch` concern (the picker's reads are `useHostFolderPicker` in the product package, the path helpers `@oppenheimer/shared/sessions`). Replaces Start session's folder session always opening in the host's home.
- 2026-12-01: **A bot's cloud starts take the whole launch** (`design/sessions/cloud-agents.md`, Bots; `design/bots/bots.md` §4.2): `start_cloud_session` and each entry of `start_cloud_sessions` take Claude Code's `model`, `effort` and `permission` (`ask` or `auto`), and every cloud's `base_branch`, so a batch launches what single starts would. No full access in the cloud: Claude Code refuses a cloud session that bypasses permissions, so the tools refuse it before the card and the runner never sends it. The runner passes the launch's model, effort and Auto to `claude --cloud` ("ask", also what no choice reads as, is not sent), which it had dropped for the console's cloud starts too. Replaces the cloud tools' `model` being Cursor's only.
- 2026-12-02: **A bot can send images to another bot** (`design/bots/bots.md` §4.6): `message_bot` and `ask_bot` take `image_ids`, up to four images of the asking turn's own chat, which the receiving bot gets as copies of its own on the message that opens its turn. Replaces a bot asked to pass on a WhatsApp photo telling the person to attach it in the other bot's chat themselves.
- 2026-12-02: **The phone's tab bar holds four** (`design/console/screens.md`, `design/clients/mobile.md`): in the console under 768px, Inbox, Plan, Sessions and Employees, in that order whatever the rail's drag order; Pull requests, Automations and Artifacts move to a menu at the head of the sidebar, which on a phone becomes a drawer that pushes the page aside, with the avatar and New session at its foot, and which every screen opens. The mobile app keeps Plan, Sessions and Employees as tabs (no Inbox screen yet), with Automations and Pull requests in a left menu drawer that pushes the tab aside, opened from a menu button on every tab; the avatar moves to the drawer's foot. Replaces the phone bar showing every rail item and the app's five tabs.
- 2026-12-03: **Antigravity's Auto is agy's own auto mode** (`design/console/screens.md`, the foot row; `packages/shared/src/agents/antigravity.ts`): an Auto session starts `agy --mode auto` (edits approved, commands in agy's sandbox, risky ones still asked), as Claude Code's Auto is its auto mode; where agy has no auto mode (no sandbox, a business account) it starts in `default`, which asks more. Replaces Auto launching `--mode accept-edits`, which asked before every command.
- 2026-12-03: **A milestone has a start and an end** (`design/plan/plan-milestones-stats-accounts.md` §2): an optional `startDate` beside `targetDate`, which becomes its end, the start on or before the end when both are set. Edit milestone asks for Start and End, and the timeline draws a band from a milestone's start to its diamond. Replaces a milestone being one target day.
- 2026-12-03: **TODO keeps one list, and its rows stay put** (`design/plan/plan-calendar.md` §6, "Changed on 2026-12-03"): a task an agent is working on keeps its row on the list with its session's state, and the day's order is pinned once drawn, so only a drag moves a row and a task new to the day joins at the foot. Replaces the With agents section (2026-11-12) and the day re-sorting by board rank.
- 2026-12-03: **The bot composer tags other bots with `@`** (`design/bots/bots.md` §4.6): an `@` at the start of the draft or after a space opens a menu of the workspace's other bots, and a pick writes `@<name> ` into the message (with `(bot <id>)` after it when another bot shares the name), which the bot reads as the bot to `message_bot` or `ask_bot`. Replaces typing another bot's name out by hand.
- 2026-12-03: **Gemini is a sixth bot provider, on a Gemini API key** (`design/bots/bots.md` §2): the OpenAI engine in Chat Completions mode against the Gemini API's OpenAI-compatible endpoint; Gemini 4 Neon by default, then Gemini 4 Carbon, Gemini 4 Hydrogen and Gemini 3.8 Flash (Argon left out, retired on 2026-12-15); after Grok, before GLM in the fallback order. A Google AI plan's own sign-in is not built: Google approves that client per app and has no way to apply yet, so a plan reaches the bots through its monthly API credits on a paid key.
- 2026-12-03: **No browser notifications, anywhere** (`design/console/inbox.md`, "No browser notifications"): at the owner's request the console no longer raises system notifications ("Notify me in this browser" is gone from the Inbox's filter menu) and the Chrome extension no longer raises Chrome notifications nor asks for the `notifications` permission; the Inbox and the extension's badge and popup are how either tells you. The extension's optional console URL, used only by a notification's click, is gone with them. A row's Mute notifications stays, for the unattended reminder. Replaces the console's notifications (2026-11-24) and the extension's.
- 2026-12-03: **The 30-minute unattended reminder is owned by the backend for every live session** (`design/console/inbox.md`, "Owned by the backend, for every live session"): `work_session` folds `lastActivityAt` and `lastActivitySeq` across starts, restarts, prompts, decision answers, leaving active work (including through `unknown`), and throttled `session.interacted` events from terminal typing (relay and direct WebRTC) and cloud chat; `SessionResponseDto` serves `unattended { key, since } | null` directly from one backend policy, and a durable `session-idle-checks` job emits `SessionUnattendedDomainEvent` → `session.changed` at the 30-minute mark. Replaces the frontend deriving unattended items from `lastReport` alone (which missed agents without `working`/`idle` manifests, adopted cloud sessions, and `unknown`-flickered turns).
- 2026-12-03: **The unattended reminder comes after ten minutes of quiet by default, and the deployment sets the number** (`design/console/inbox.md`, "Ten minutes by default, set by the deployment"): at the owner's request a live session at its prompt with no conversation activity for `SESSION_UNATTENDED_AFTER_MINUTES` (10 unless set, 1 to 1440) is an Inbox item, and its durable idle check is due then; the console reads the number from `GET /health/capabilities` and each session's `unattended.afterMinutes`, so the sidebar's "Idle reminder" and the card say the minutes in use. Checks queued at thirty before the change recompute from the policy when they run. Replaces the thirty minutes of the 2026-12-03 line above.
- 2026-12-03: **Every open session is reminded, and Mute is kept by the API** (`design/console/inbox.md`, "Every open session moves or is closed"): at the owner's request ("all the sessions are moving or should be deleted"), an open session is `unattended` once quiet past the threshold whatever its state (idle, `unknown`, blocked, stopped, failed, a launch never ready); only a working agent, a session being closed or closed, and a session the reader muted are left out. The quiet clock also starts on the request, a retried start, the first failure and the first stop; Done on a "waiting on you" item no longer hides the reminder. Mute moves from one browser's localStorage to `session_mute` per person (`PUT /v1/sessions/{id}/mute`, `muted` on every session, `unattended` null when muted), handed over once from the old key. Replaces the eligibility of the 2026-12-03 backend reminder line above and the device-only mute of 2026-11-24.
- 2026-12-03: **A bot's turn folds at 70% of its model's window, up to 400,000 tokens** (`design/bots/bots.md` §2): on the 1M models the owner runs, the old cap (70% of `min(window, 128,000)`, about 90,000) folded a turn at 9% of its window. 400,000 is where Claude Code's own default folds on a 1M model; a model whose window nobody knows folds within the smallest a provider offers (200,000), and the bot catalog carries, by provider, the published window of the models whose engines cannot report one: GPT-6.2 Sol (922,000 on the API, 500,000 on a ChatGPT sign-in), Grok 4.7, GLM-5.4 and 5.3, Gemini 4 Neon and 3.8 Flash. Replaces 2026-11-09's 128,000 cap.
- 2026-12-04: **Time on a session is sent with `fetch` and `keepalive`, and its project is read through the session** (`design/analytics/analytics.md` §3): the last send as a tab goes away cannot be `navigator.sendBeacon`, which only `POST`s, so it is the same `PUT` with `keepalive`; `session_attention` keeps no `projectId` of its own, so a session moved to another project takes its time with it; the idle threshold is saved by its own `PUT /v1/profile/attention-idle`; and a session drawn on an Inbox card counts nothing. Replaces the beacon and the `projectId` column of the Analytics line above.
- 2026-12-04: **Antigravity is a third cloud a host starts** (`design/sessions/cloud-agents.md`, "Antigravity on Remote Agents"): beside Claude Code's and Codex's, New session's Cloud lists Antigravity; the host's runner (`session.cloud.antigravity`) runs `agy --remote-agent --project=<the session's project's name> --prompt-interactive <task>` once, reads the conversation's id as it leaves, and the session lives in Google's Remote Agents on the owner's Google AI Pro or Ultra plan. The remote project is fixed at the create and a missing one is to be created. Remote Agents has no API, so the CLI is the way in; the Gemini API's Antigravity agent, on a paid key, is left for later. Not for the bots yet, and not yet watched live. A draft that ran it as a chip inside a host session's terminal was dropped at the owner's word before it merged.
- 2026-12-04: **An Antigravity cloud start makes the remote project it does not find, and takes no permission level** (`design/sessions/cloud-agents.md`, "Antigravity on Remote Agents"): `agy --project=<name>` falls back to the machine's default remote project when the name is unknown, so the runner looks the project up first, without the task, and starts a missing one with `--new-project` from a directory named after it; and a remote conversation's approvals are the account's Remote Agents settings, which no flag sets, so no `--mode` is sent, no level is recorded and New session hides Ask and Auto, as for a vendor's cloud. Replaces sending the task with `--project=<name>` alone and the session's Ask or Auto as `--mode`.
- 2026-12-04: **A session's marks are one click, and an idle card mutes its session** (`design/console/inbox.md`, "One click to mute, from the row and from the card"): at the owner's request Mark as unread and Mute notifications leave the Notifications & read pane for the first level of a session row's menu and of the selection's menu, and the unattended Inbox card gains Mute session, which mutes it through the API, takes the card off the list and offers Undo in a toast. Replaces the 2026-11-24 Notifications & read sublevel.
- 2026-12-04: **The plan's share goes to the hour of the later reading, and the price table keys by undated id** (`design/analytics/analytics.md` §4, §5, §7): tokens are kept by the hour, so a rise between two readings is split among the sessions that worked in the hour of the later one, by cost, or by tokens when nothing in the hour has a price; a rise in an idle hour goes to the hour before, and is dropped when that one was idle too. `MODEL_PRICES` lives at `@oppenheimer/shared/pricing`, matched on the undated, lowercased id, a tiered model at its lower tier; Plan's Stats prices the tokens of turns that reported no cost. `GET /v1/analytics` compares only on `compare=true` and lists at most 500 sessions, saying when it cut the list; it needs `tasks:read` beside `sessions:read`, since it names tasks. A lower plan reading is a reset only when the window's reset time moved on; otherwise it is a stale figure from another session on the account and moves nothing.
- 2026-12-04: **Analytics is four ranges ending today, grouped by project, task or session** (`design/analytics/analytics.md` §6): the screen offers today, 7, 30 and 90 days, each against the range before, instead of this month and a custom range; the table under the charts groups by project, task or session and stands in for a project filter; a session's Usage line on its pane is left for later. Replaces the range picker and the project filter of the Analytics line above.
- 2026-12-04: **Analytics opens on large figures and a year of activity** (`design/analytics/analytics.md` §6): at the owner's word that the screen was not striking enough, the six equal cards become four large figures over a quieter row. They are followed by the last 52 weeks as a grid of dots with streaks and a bar per week, read on its own and without the comparison; the three busiest models ranked with their agent's mark beside a share-of-tokens ring; and a dial of the busiest hour for the agents' messages. `GET /v1/analytics` answers `messagesByHour`, by clock hour in the reader's zone. A day counts towards a streak when an agent worked or the person attended a session, and the current streak still counts while today has nothing yet. Replaces the six cards and the Models list of the Analytics line above.
- 2026-12-06: **Analytics' headline is eight plain tiles** (`design/analytics/analytics.md` §6): at the owner's word that the large figures with their change lines read as busy, each figure is a tile with its label and nothing else: attended, tokens, cost at API prices, weekly points, open, messages, tool calls, 5-hour window. The comparison against the range before leaves the headline; the header still names the range it is set against. Replaces the four large figures over a quieter row of 2026-12-04.
- 2026-12-05: **Artifacts' gallery filters and deletes in place** (`design/bots/artifacts.md`, Decided, "The console"): at the owner's request the gallery gains a filter row (search over titles, Bot, Kind, Sharing, Clear) kept in the address, a Delete on each card's hover, asked first, and a checkbox per card with a selection bar that deletes the picked cards, the bulk pattern Projects uses. Deleting from a card stays on the gallery; deleting from the page still goes back to it.
- 2026-12-06: **Analytics becomes five tabs: Work, Sessions, AI, GitHub and Bots** (proposed; `design/analytics/analytics-tabs.md`). The owner asked to split Analytics by area and to think through what each area can measure. Each tab answers one question, opens on plain tiles, and keeps the range and the project filter in the address. Work reads `plan_event`. Sessions reads the session log, including agent time and how long agents wait on you, which was listed as later in `analytics.md` §9. AI is the existing screen as its Overview, plus Models, Tools and Limits pages, and prices and counts the bots' turns with `costOf`. That is the money the bots' `/usage` card left out. GitHub is `/pulls/analytics`, moved and redirected, as `design/pull-requests/pull-requests.md` §5 foresaw, widened with CI findings and the agent funnel. Bots covers turns by origin and how they end, approvals and time to decide, goals and automation runs. New data: a `focused` kind in `plan_event`, since focus changes are not logged; and a bots' ledger (`bot_usage`, `bot_tool_usage`, `bot_turn_time`, `bot_decision`, `bot_goal_end`) of counts and outcomes that survives a cleared chat, since clearing deletes the turns and a finished goal's row; it is bucketed by the hour, keeps each turn's failure reason, and stores fresh input (less cache reads and writes, which a bot turn's input includes) so `costOf` prices a bot's tokens as it prices a session's. `GET /pulls/analytics` takes the shared range and a project. A session's pull requests are the ones its log says it followed (`pull.watched`), since `session_checkout.pushedAt` is never written. Host uptime, prompts and pushes from the runner, skill counts and stored pull request history wait for slices of their own.
- 2026-12-06: **Analytics' tab shell is built, with AI and GitHub** (`design/analytics/analytics-tabs.md` §8, slice 2): `/analytics` opens the tab last used on this device, AI the first time; only built tabs are drawn. The range is shared in the address, and pull request analytics reads it, so its default becomes 7 days, where it was a month, and `GET /pulls/analytics` gains `today`, the reader's calendar day in the zone the console sends, as on the AI tab. `/pulls/analytics` redirects to `/analytics/github` with its old range. The project filter leaves slice 2 for a slice of its own, since the pull request read takes no project yet.
- 2026-12-06: **Analytics' tabs are rows in its sidebar** (`design/analytics/analytics-tabs.md` §8, slice 2 as built): at the owner's word, the tabs leave the pill strip under the header and become the sidebar's rows beside the rail, one per tab with its glyph, as Plan lists its views; the header keeps the title and the range. Replaces the pill tabs of slice 2 as first built.
- 2026-12-07: **Analytics filters by project** (`design/analytics/analytics-tabs.md` §2, §6, slice 2 as built): a Project picker beside the range, in the address as `?project=`, on every tab but Bots. `GET /pulls/analytics` takes `projectId` and counts the watched repositories of that project; a project the caller cannot see is `PROJECTS_001`, and a project with no repositories, or none watched, answers an empty period that says which. A stale project link opens on all projects.
- 2026-12-07: **Analytics' Work tab is built** (`design/analytics/analytics-tabs.md` §3, slice 3 as built): `GET /v1/plan/analytics` reads `plan_event`, which gains the kind `focused` (a task's To do day or flag moved; it wakes no bot). Cycle time is creation to completion; a slip is a due date moved later or removed; cost per completed task counts only the range's cost of the sessions linked to the tasks completed in it. The read needs `sessions:read` beside `tasks:read`, as `GET /v1/analytics` does, since it shows sessions' time and cost. Plan's Stats links to the tab.
- 2026-12-07: **Analytics' Sessions tab is built** (`design/analytics/analytics-tabs.md` §4, slice 4 as built): `GET /v1/analytics/sessions` lives in the analytics module, which composes reads across modules, since sessions per task crosses the tasks module; it needs `sessions:read` and `tasks:read`. Agent time comes from `agent.observed` clipped to the range and the reader's midnights; once a session is stopped, failed or closed, an observation opens no time until it starts again. It reads at most 500 sessions and says so.
- 2026-12-07: **The bots' ledger is built** (`design/analytics/analytics-tabs.md` §7, slice 5 as built): five tables keyed to the bot, never to the turn, card or goal, so a cleared chat keeps them; each row is written in the transaction that ends the turn, card or goal. A turn cancelled while queued counts as a turn of no time. The run history reads a bot run's outcome from `bot_turn_time`. The backfill skips folded steers; goals ended before the ledger cannot be recovered.
- 2026-12-07: **Analytics' GitHub tab is widened** (`design/analytics/analytics-tabs.md` §6, slice 7 as built): CI failures diagnosed, pull requests the sessions followed and how many merged, and review sessions with their time, all in the one `GET /pulls/analytics` read over the tab's own window and watched repositories. A followed pull request is matched to GitHub's closed list by repository id and number; one past the 150 cap is counted apart and the merged share reads "at least". A partial index serves the follow read.
- 2026-12-07: **AI's Overview, Models, Tools and Limits pages are built, and AI counts the bots** (`design/analytics/analytics-tabs.md` §5, slice 6 as built): spend totals add the bots' ledger beside the sessions and split by source; time and the plan's share stay the sessions'. `GET /v1/analytics` now needs `bots:read` too, since a scope grants no more than its name; a token without it gets 403 where it read the sessions before. Limits reads the sessions' readings only, for every account. The design system's line and area charts draw a gap where a value was not measured.
- 2026-12-07: **A failed start is one whose agent was never seen running** (`design/analytics/analytics-tabs.md` §4, slice 4 as built): a `session.failed` counts as a failed start when it comes after the last request or retry and before any `agent.observed` state but `unknown`, not before `session.started`, which the runner writes once the terminal exists, before the clone, the worktree and the agent's launch. A clone, worktree or launch that failed used to count as a run that failed and appear in no failed-start figure. The read carries the last request or retry before the range, so an attempt begun before it is judged on its own agent.
- 2026-12-07: **Artifacts moves from the rail into Plan's sidebar** (`design/bots/artifacts.md`, Decided, "The console"; `design/plan/plan-product.md`, Sidebar): at the owner's word that Artifacts should not be a section of its own, the gallery becomes a view of Plan, after Projects, at `/plan/artifacts` with the workspace's page count, and a page opens at `/plan/artifacts/<id>`. `/artifacts` and `/artifacts/<id>` go on to the new addresses. The view is left out while the `artifacts` flag is off. `publish_artifact`'s description says where the page is, and borrows more of Claude Code's artifact wording: who else will read it makes a page, the bot's own verdict stays in the chat with the page offered in one line, and it never publishes a page that imitates a real person or organization or a record presented as genuine.
- 2026-12-07: **Analytics' Bots tab is built** (`design/analytics/analytics-tabs.md` §7, slice 6 as built): `GET /v1/analytics/bots` in the analytics module, over the ledger, automation runs and kept artifacts, with no project. A tool approved every time, at least three times, is named a candidate for auto; the time to decide counts only cards a person answered.
- 2026-12-07: **The Bots tab names only tools a person can allow as candidates for auto** (`design/analytics/analytics-tabs.md` §7, Waiting on you and slice 6 as built): a tool decided call by call (`perCallOnly`: merging, sending or scheduling mail, submitting in the browser, archiving a project, changing a host's settings) is never named, however often it was approved, since Permissions offers no Allow for it. The analytics module reads the allowable tools from the bots' tool catalog through a port bots-chat exports, not a list of its own.
- 2026-12-07: Limits reads a pace whose run-out date has already passed, with no reading at 100%, as not measured (stale), not as a forecast (analytics-tabs.md).
- 2026-12-07: Analytics' headline tiles take the owner's reference style: an icon and label in the figure family's colour, the figure with a short unit, and a sparkline of its days where the read has them. This supersedes the 2026-12-06 "eight plain tiles" decision in look only; no comparison is added (analytics-tabs.md).
- 2026-12-07: **The session chat reads Claude Code's task list** (`design/sessions/terminal-and-chat.md`, Console): `TaskCreate`, `TaskUpdate`, `TaskList` and `TaskGet` are folded into the task list the composer already shows, each task kept under the number the CLI gave it, a deleted one dropped and a failed call ignored. The list is the session's, so it stays above the composer across turns until every task is done; a `TodoWrite` list still goes with its turn. While the turns held start after the conversation's first (a long session opens on its last turns), or an update names a task they never made, no list is drawn rather than part of one.
- 2026-12-07: **Bots can play effects over their chat** (proposed; `design/bots/chat-effects.md`): at the owner's ask, a `play_effect` tool names one of confetti, fireworks, bombs, balloons, hearts, snow, stars, rain, rocket, money, trophy, matrix or love (a love attack), and the console draws it over the screen once as the call lands. When the person asks, or unasked for something worth celebrating, never on bad news while the person is worried (rain is for a gloomy mood told lightly); two a turn; never replayed from history; nothing under reduced motion; not offered where the reply goes out as text.
- 2026-12-08: **A bot plays a sequence of effects when the person asks for several or all of them** (`design/bots/chat-effects.md`): one `play_effects` call a turn plays up to every effect once, one after another without the person saying "next", all of them in the order confetti, fireworks, balloons, stars, trophy, rocket, money, hearts, love, snow, rain, matrix, bombs. The two-a-turn cap stays for the unasked `play_effect`. The console plays every effect one at a time through a bounded queue, cancelled with its timers when the chat closes or moves to another bot, and starting nothing once reduced motion is on.
- 2026-12-09: **When a bot plays an effect unasked is drawn more sharply** (`design/bots/chat-effects.md`): a moment that stands out (the person celebrating or praising a finished job, work they cared about done, money in) gets one, and ordinary work (a task handed over, a step done, a status, a plain thanks) gets none. Asked for by the owner after "lets go, awesome work!" on the month's invoices played nothing.
- 2026-12-10: **A bot can be duplicated** (`design/bots/bots.md`, §1): Duplicate in its menu makes a copy right after it, its name numbered, set up as it is (description, face, home host, engine, approval level, learning, sections, both documents, its skills, and its tool decisions and approval rules, so it never asks less than the source) with none of what it has lived (chat, memory, routines, grants for one subject, channels, urgent-notice channel), and opens the copy's Profile.
- 2026-12-10: **A bot turn that makes 50 tool calls without a word to the person stops as `adrift`** (`design/bots/bots.md`, §2, proposed): a third guard beside the silent model (`stalled`) and the loop guard (`loop`), which a weak model making varied calls in silence slipped past for minutes until Stop. The count resets on text to the person or a steer. It offers no retry; a goal or a loop goes on past it with the turn's work kept, as past `stalled`.
- 2026-12-10: **A session chat's turn shows how fast the model wrote** (`design/sessions/terminal-and-chat.md`, Console): `Working for 3m 39s · 52 tok/s` in the turn's header, kept once it settles: the output tokens of its answers over the time from the prompt or a tool's result to each answer's last line, so tools' run time is left out. Claude Code sessions only, since OpenCode's line times are when a part started. None under a second of writing, or from a host that sends no counts.
- 2026-12-12: **GPT-6.3 Astra in Codex sessions and bots** (`design/console/screens.md`, "What each agent offers"): OpenAI released it on 2026-12-11 (`gpt-6.3-astra`), and the owner asked for it in new sessions and in bots. It leads Codex's list at GPT-6.2 Astra's levels (up to `ultra`, `low` by default); GPT-6.2 Sol stays the default. OpenCode's `openai/` rows and the OpenAI and ChatGPT bots read Codex's list, so they follow.
- 2026-12-12: **A bot gets a home of its own on its host, and its turns run there with a shell** (proposed; `design/bots/bot-homes.md`, evidence in `research/bots-with-a-computer.md`): each bot is a folder `<workspace>/bots/<bot-id>/` laid out like a session's (`AGENTS.md`, `SOUL.md`, `INSTRUCTIONS.md`, `USER.md`, `MEMORY.md`, `memory/`, `journal/`, `skills/`, `bin/`, `state/`, `inbox/`, `files/`, `scratch.noindex/`), each entry with one owner; what steers the bot (settings, hooks, git directory) sits in the runner's `~/.oppenheimer/bots/<bot-id>/`. A turn of the person's own is one headless Claude Code or Codex run in the home; other people's turns stay on today's engine. The bot is trusted like the person's own session on that host, with no sandbox (the owner's call). Each bot has a runtime, `oppenheimer` or `host`, so it can be switched back; a spike runs the bot evals on both first. Replaces 2026-10-15's "the loop runs in Oppenheimer, not on a host" for bots on the `host` runtime, and `research/orca-bots.md`'s "not to take" of running the bot's loop on a host; `bots/` replaces the work folder's reserved `agents/<agent-id>/`.
- 2026-12-11: **Six more chat effects: jedi, ironman, ninja, dragon, wizard, chef** (`design/bots/chat-effects.md`): the owner's picks, drawn over the whole screen like the rocket and the money: a lightsaber duel, Iron Man's arc reactor and flight, a ninja's dash and throwing stars, a fire-breathing dragon, a wand's spell, a chef throwing dishes. A show of all of them is now 19 effects long, bombs still last.
- 2026-12-12: **A bot's home has one source and one runtime in the end** (`design/bots/bot-homes.md` §3.1, §3.3, §4.1, §4.2, §6.1, from the owner's review): one table decides who writes each entry; the home's files are the only source, Settings edits them through the bot's one queue, and Oppenheimer keeps a read-only snapshot with no parse-back; `AGENTS.md` is rendered by the API's prompt policy and only written by the runner; each agent's skill folder is a field of its catalog entry; there is no fallback per tool to the old engine; other people's turns run on the host with no shell, outside the home; and the `oppenheimer | host` switch is temporary, per provider, the old path deleted once a provider passes the evals, Grok and Gemini the one exception. Replaces the same day's two-way copy, per-tool fallback and permanent per-bot runtime.
- 2026-12-13: **A bot builds a program once and runs it again tomorrow** (`design/bots/bot-homes.md` §0, §3, §4.3, §6, §7, from the owner's second review): the promise is stated and tested first, by a weekly invoice report on fixture data run again after a runner restart. A kept program is `projects/<name>/` (source, tests, runtime version, lockfile) with a small `bin/` entry point; its installed environment is `envs.noindex/<name>/`, outside git and scratch, rebuilt from the manifests. `files/` holds deliverables, out of git, removed after 90 days unless in `files/keep/`, never restored by Undo. A skill that runs code carries a fixture and expected result and is `ready` only once its check passes (an empty output fails). Work that outlives a turn is a runner-managed job with an id, status, logs and cancel, published through the bot's queue and adopted again after a runner restart. Oppenheimer's copy becomes a restorable backup (projects, `bin/`, `state/` included), so a home moves with the old host offline and routines pause until it is restored. Slice 0 runs five named computer tasks instead of the tool evals, whose suites are listed by area and run as each area lands; a Computer tab comes later. Replaces the same day's eight-eval spike and snapshot.
- 2026-12-13: **A bot reaches every host and every bot of its workspace, the same on any host** (`design/bots/bot-homes.md` §4.4, the owner's ask): the home host is where a bot thinks, not the limit of what it touches. Its commands go to the API over the runner's link, so it starts sessions on any online host and asks, messages or creates bots homed on any host; a message to another bot is a turn in that bot's queue on that bot's home host, under today's chain guard. Each bot picks its home host (the workspace default unless named), so one workspace spreads bots across hosts. The manual and `runner mcp` toolset are rendered the same for every host, so commands, reactions, effects, cards and artifacts are equal; only the host's own programs and sign-ins differ. Evaluated with `bot-session-launch` on a second runner, a new `bot-peers` suite, and `bot-react`/`bot-effect` on a bot homed there.
- 2026-12-14: **A `host` bot's own turns run on its home host over the runner link** (`design/bots/bot-homes.md` §7, slice 1): the link gains `bot.turn`, its output batches, its end and Stop, sent only to a runner whose hello names it, run only in `full` exec mode, one turn per bot at a time. A bot's `runtime` (`oppenheimer` or `host`) is a column set through the API; the console switch waits for slice 2. A chat's Claude Code conversation is kept per host and resumed by id, never "the latest"; Clear history erases it. A contact's turn stays in the API whatever the runtime. On the host the bot has the host's shell and its folder and none of Oppenheimer's tools until slice 4, and its prompt says so.
- 2026-12-14: **DeepSeek is a seventh bot provider, on a DeepSeek API key, and OpenCode's picker names V4.1 Flash 1214** (`design/bots/bots.md` §2): DeepSeek released V4.1 Flash 1214 that day. Bots reach it on the Claude engine through DeepSeek's Anthropic-compatible endpoint, as GLM through z.ai's, without web search; `deepseek-flash` (V4.1 Flash 1214) by default, then `deepseek-v4-pro`, low to max effort, no images; last in the fallback order, after GLM. OpenCode's `deepseek/deepseek-flash`, the same alias, is labelled V4.1 Flash 1214 and listed before V4 Pro.
- 2026-12-15: **A `host` bot has its home on its host, laid out and committed by the runner** (`design/bots/bot-homes.md` §7, slice 2): before each turn the runner writes the layout of §3 from the API's manual, `USER.md` and the seeds of `SOUL.md`, `INSTRUCTIONS.md` and `MEMORY.md` (written once, empty when there is none), links `CLAUDE.md` and the skills, and after it commits the home's own entries to a history outside the home. The manual of a `host` turn names where each document is instead of carrying it. The console's Home host gains Where it works. A Claude turn says it is working while the model streams reasoning or a tool's input, so a long write is not stopped as a silent model. Evaluated live with `bot-home-live`, the spike's build and reuse on GLM through the API and a runner.
- 2026-12-16: **Settings and a `host` bot's home agree** (`design/bots/bot-homes.md`, slice 3a). A Soul or Instructions save is written into the home first and saved only once the host took it (`BOTS_054` otherwise). What a turn changes there comes back with the home's backup as the next revision, by the bot. The Settings edit waits on the runner's per-home lock, up to two minutes, instead of becoming a new kind of turn in the API's queue. The backup's memory and file listing are sent and not yet stored. Jobs are slice 3b.
- 2026-12-16: **A `host` bot runs jobs that outlive its turn** (`design/bots/bot-homes.md`, slice 3b). `opp job start` (the runner, through a shim on the turn's `PATH`) runs a command in its own process group rather than a tmux window, since the runner's service already leaves its children running on a restart. A job's end takes the home's lock, publishes only on success, commits `job <id>` and wakes the bot with one background turn keyed by the job, in the conversation and scopes of the turn that started it. At most 4 at once, 24 hours each; a reboot makes a job `lost`.
- 2026-12-16: **Several accounts on one device, switched per tab** (proposed; `design/foundations/accounts.md`): the owner works on personal projects and for two organizations and wants each "completely isolated in everything", switched "as when you change Gmail account" from the account menu, kept in the tab's state rather than the URL. Each context is its own account, with its own one workspace as `auth.md` decides; Better Auth's `multiSession` holds up to five on a device, and a request picks one with `X-Oppenheimer-Account`, selected in one middleware that fails closed. One account with several workspaces was rejected: hosts, the GitHub sign-in, tokens, settings and agent logins are per user and would have been shared. One runner serves a machine's accounts as one host each, with an identity, a link and agent homes per account.
- 2026-12-17: **A child session is the control plane's, listed under its parent** (`design/clients/mcp-cli-and-agent.md`, "Children the console lists"): the owner wants nested sessions as Claude Code's cloud sessions have them. `runner sessions run` asks the control plane (`session.spawn`), which makes the child as the parent's owner, in its project, on its host and at its permission level, records `parentSessionId`, and sends the host its create; the sidebar draws it under its parent with a fold. A tree is at most three deep and a session runs at most eight children (`SESSIONS_065`, `SESSIONS_066`). Without a link, or for a parent the control plane never made, the child is made on the host alone as before. A child's own worktree by default, cut from the parent's local HEAD, was decided too and is the next change: every worktree is cut from `origin/<base>` today.
- 2026-12-17: **Analytics and the automations runs list share one compact period picker** (`design/automations/automations.md`, The overview): the owner asked for Yesterday and a custom date picker in Analytics, then for one unified, narrow control there and on automations. The named ranges are a `DateRangePicker`'s presets and its calendar picks any days up to 90, in the address as `from`/`to`; GitHub keeps its four rolling ranges without a calendar. `GET /automation-runs` takes `from`, `to` and `timeZone` beside `window`.
- 2026-12-17: **A child session gets a worktree of its own, cut from its parent's HEAD** (`design/clients/mcp-cli-and-agent.md`, "A child's own worktree"): the owner asked for it as the default. `runner sessions run` reads the parent's HEAD and the child's branch is cut from that commit, which the host's store already holds, so nothing is pushed; `session.spawn` and `session.create`'s checkout carry it as `startCommit`, kept on `session_checkout`. Uncommitted work stays the parent's, and the agent is told to commit first. `--here` keeps the shared folder; a folder parent, or one over several repositories, still shares its folder.
- 2026-12-17: **The run-history chart follows the runs list's period** (`design/automations/automations.md`, The overview): the owner asked for the chart beside the runs to draw the days the list picked instead of always the last thirty. `GET /automation-runs/history` takes `from` and `to`, days in its `timezone`, which win over `days`; the Automations tab keeps thirty days.
- 2026-12-17: **Accounts paired on one machine trust each other at the OS level** (`design/foundations/accounts.md` §8): Codex's security review of the runner's identities found that every account's sessions run as the machine's one OS user, so an agent in one account's session can read another's identity, checkouts and agent homes. The owner accepts it as the threat model: one person owns every account on a machine; the plan isolates everything that crosses the control plane, and on the machine per-account folders and homes keep accounts apart by layout, not by permission. An OS user or sandbox per account is left for later, if ever needed.
- 2026-12-17: **A session's commits are signed as its creator** (`design/foundations/protocol.md`, `session.create`'s `gitAuthor`; `design/foundations/accounts.md` §7.3): no profile reached the runner, so the git identity per account the plan asks for travels on the launch, the creator's name and their e-mail only once verified, set as git's author and committer on the session's environment, with an empty address rather than the machine's when none is verified; a child takes its parent's. Without it the machine's git configuration signs, as before.
- 2026-12-17: **The Inbox's list is the console's sidebar** (`design/console/inbox.md`, "No sidebar" and Decided 3): the owner asked for the Inbox laid out like the other pages, with no custom width for its list. From 768px the list column is the shell's sidebar, at its width and on its surface, with the brand row, the account row at the foot and the page bar's toggle; the deck takes the pane. Phones keep the list as the page, its head the top edge with the menu toggle, giving way to the deck.
- 2026-12-17: **A `host` bot's turn has Oppenheimer's tools, all at once, run in the API** (`design/bots/bot-homes.md`, slice 4a). This replaces §4.2's area by area: the turn's Claude Code reaches the toolset an `oppenheimer` turn has through `runner mcp --bot`, which the runner carries to the API on the turn's own command (`bot.tool.list`, `bot.tool.call`, `bot.tool.result`), so the tool runs where it always did, with its scopes and approvals. The tools for memory, Soul, Instructions and skills are left out there, since the home's files are those. `opp` commands for the same tools and guest turns come later.
- 2026-12-17: **A contact's or a group's turn of a `host` bot runs on its host as a guest** (`design/bots/bot-homes.md`, slice 4b), as §4.1 planned, rather than in the API as slices 1 to 4a left it. The runner starts Claude Code in `~/.oppenheimer/bots/<home>/guest/`, an empty folder outside the workspace, with `--tools ""`, `--strict-mcp-config`, `--setting-sources ""` and Claude Code's own switches for `CLAUDE.md` files and its memory off, and lays out, commits and backs up nothing. The guest's turn keeps what it had in the API (the chat's history sent with each turn and no Claude Code conversation resumed, since one stored by a home turn of the same chat would show the contact the owner's transcript; no tools of the bot's or the engine's, none of the owner's memory) and needs no `full` exec policy, since it has no shell. A guest's turn that carries an image stays in the API, which reads it to the model, until the host passes images. A runner that does not name `bot.guests` is refused the turn rather than handed it, since it would run it in the home. §4.1's "only the channel's own commands" stays unbuilt: a contact's turn has had no tools since the API's guard for contacts, and still has none.
- 2026-12-18: **A Claude subscription's token runs a bot's Claude turns** (`design/bots/bot-homes.md`, slice 5, first part). A key saved for Anthropic that is the token `claude setup-token` prints goes to Claude Code as `CLAUDE_CODE_OAUTH_TOKEN`, in the API, in a home and as a guest, and is billed to the plan; the runner is told by `credential.subscription` and only one naming `bot.subscription` gets it. `research/ephemeral-cloud-machines.md` §8 ruled `setup-token` out for logging in cloud machines, so the platform would not hold vendor credentials there. This is a different case: it is the workspace's own key for its own bots, stored sealed like the API keys it already holds, and the owner asked to run their bots and evals on their subscription. The host's own sign-in (§4) stays unbuilt.
- 2026-12-18: **A bot's home moves with its git history, kept by Oppenheimer** (`design/bots/bot-homes.md`, slice 6, first part). §6 planned to restore a moved home from the backup, but slice 3a's backup holds only the documents. Instead the runner sends a git bundle of the home after each commit to `PUT /hosts/self/bots/{botId}/home`, kept as one object per bot in the deployment's storage (7 MB at most, under the proxy's 8 MB), and before each turn a host checks its own history against the kept one by its SHA-256 (304 while unchanged), restoring it where it has none and setting its own aside where the home came back with newer history; a bundle it cannot get fails the turn of a home with no history there rather than starting the home over. Only the bot's home host may write or read it. The routines' pause, the environments' rebuild and the old home's `.moved-<date>` stay unbuilt.
- 2026-12-18: **The Computer tab reads a bot's home off its host, live** (`design/bots/bot-homes.md`, slice 7, first part). Settings → Computer lists the home's files by top folder and the bot's jobs, and opens a file or a job's log, through two link messages a runner naming `bot.computer` answers; nothing of the home is stored by the API for it. `.noindex` and hidden folders are left out, a file is cut at 64,000 bytes, and a path is checked against the home after its links are resolved. §7 planned the tab to fall back on the backup while the host is off; that is not built: an offline host is a state the tab says, with what to do.
- 2026-12-19: **Analytics' breakdown is paged by the API** (`design/analytics/analytics.md` §7): at the owner's word that the table was not paginated, `GET /v1/analytics` stops listing sessions, projects and tasks and needs `sessions:read` and `bots:read`; the table under the charts reads `GET /v1/analytics/breakdown`, one page of sessions, tasks or projects with their total, which needs `sessions:read` and `tasks:read`. Replaces the 500-session list of the 2026-12-04 lines above.
- 2026-12-19: **The Sessions tab counts every session and pages its table on the API** (`design/analytics/analytics-tabs.md`, slice 4): the activity read walks every session that lived in the range, 500 at a time, instead of stopping at the 500 most recently active, so the tab's totals and charts are no longer wrong past 500 and its "these numbers count the 500 most recently active" callout goes. `GET /v1/analytics/sessions` stops listing sessions, projects and tasks; the table reads `GET /v1/analytics/sessions/breakdown`, one page of sessions, tasks or projects with their total, which needs `sessions:read` and `tasks:read`. Replaces the 500-session cap of the 2026-12-07 slice 4 line.
- 2026-12-19: **AI's Tools page is ranked and paged by the API** (`design/analytics/analytics-tabs.md`, slice 6): `GET /v1/analytics/tools` stops sending every tool and sends the two ranked lists instead (the 8 that grew most, the 8 that failed most of those with at least 5 reported calls), ranked over every tool; the every-tool table reads `GET /v1/analytics/tools/breakdown`, one page with the total, which needs `sessions:read` and `bots:read` as the figures do. Replaces the whole tool list of the 2026-12-07 slice 6 line.
- 2026-12-19: **The Inbox reads past its caps** (`design/console/inbox.md`, "The Inbox reads past its caps"): the console looks marks up by key (`POST /v1/inbox/marks/lookup`, at most 200 keys a request) instead of reading the newest 1000, so an old done mark is never lost and a mark on an item that no longer exists costs nothing; `GET /v1/inbox/reports` is paged by a keyset cursor and the console walks every page, keeping what it read when a later page fails; bots' pending approvals and notices are read without the cap of 100, a bot having at most one of each; and every failed run of the last 24 hours is read, page by page. The batch write answers its selection's marks. Replaces the caps of 1000 marks, 100 open reports, 100 approvals, 100 notices and 100 failed runs.
- 2026-12-19: **The Plan board reads each column a page at a time** (`design/plan/plan-product.md` §2): at the owner's word, each column reads `GET /v1/plan/columns/{status}` (50 cards in board order, the board's project and milestone filter, the column's total, a keyset cursor on the rank; `tasks:read`), its head shows the API's count and **Load more**, a card-shaped row after its last card, reads the next page, above a hairline and the column's Add task. The header's counts are `GET /v1/plan/counts` (overdue against the reader's `today`), which the Milestones header, Plan's nav and the rail also read for their open count; **Move to** sends `position: 'end'`, a new form of `POST /v1/tasks/{id}/move`, so its cards land at the true end of the column. On the web board this replaces Done's "Show *n* older" fold of the 2026-11-09 line; the phone app still folds. The other readers of `GET /v1/tasks` (the filter menus' counts, TODO and its counts, the project overview, the pickers, the timeline, Start session, the Calendar, the Inbox's agent tasks, the phone app) still read the whole list, listed in the note as remaining work.
- 2026-12-19: **A session started from a task is named after the task's title** (`design/plan/plan-product.md`, Start session). The API names it at the start, unless the request names it, so the sidebar and the task's card say the same thing; the prompt stays the title and the notes. Before, the namer titled it from the prompt, and could rename it as the conversation went on; a name given at the start is the person's and stays.
- 2026-12-19: **The Work tab counts every task and pages its open milestones on the API** (`design/analytics/analytics-tabs.md`, slice 3): the read walks every task the range touches, 1,000 at a time by id, instead of following at most 2,000, so the tab's figures are no longer short for a busy workspace and its "the figures count the first 2,000" callout goes. `GET /v1/plan/analytics` stops listing open milestones (cut at 20, "and n more", from at most 500 read) and says how many are open; the Milestones panel reads `GET /v1/plan/analytics/milestones`, one page of every open milestone, late first, then by target date, name and id, ordered in SQL, which needs `sessions:read` and `tasks:read` as the tab does. Replaces the 2,000-task and 20-milestone caps the tab was built with on 2026-12-07.
- 2026-12-19: **A bot's revisions, cards and follow-ups are read a page at a time** (`design/bots/bots.md` "Revisions and activity", `design/bots/bot-subscriptions.md` "Reading them", `design/bots/quiet-wakes.md`, `design/console/inbox.md`): `GET /v1/bots/:id/documents/:name/revisions` (50 newest first, up to 100), `GET /v1/bots/:id/approvals` (up to 50, its status filter kept) and `GET /v1/bots/:id/follow-ups` (a new status filter, up to 50, with the count in that status) answer `{ data, meta: { limit, nextCursor } }`, walked newest first by a keyset cursor. Settings shows the first page of a document's history and **Load older revisions**, a failed page saying so under the rows already read, with Try again; the activity panel's Watching reads `status=active&limit=3` and says "*n* more" from the total; the console's pending card, `opp`'s wait and the MCP server read the page. Replaces the single capped arrays (100 revisions, 50 cards, 50 follow-ups active first), whose older rows could not be reached.
- 2026-12-19: **Settings → Mail's scheduled sends and Settings → Memory's facts are read a page at a time** (`design/channels/mail.md`, 2026-12-19 line; `design/bots/bots.md`, Settings → Memory at the account): `GET /v1/mail/scheduled` answers `{ data, meta: { limit, nextCursor } }` (50 unless asked, 100 at most), soonest first on `(scheduledFor, id)`, instead of the soonest 100 with the rest cut; `GET /v1/bot-memory/person` is replaced by `GET /v1/bot-memory/person/about` (the text, the shape `PUT` answers) and `GET /v1/bot-memory/person/facts` (`{ data, meta: { limit, nextCursor, total } }`, 50 unless asked, 100 at most, newest first across the person's bots on `(createdAt, id)`), instead of every fact at once (up to 500 a bot, times the bots). Both walk by a keyset cursor that refuses one it did not issue, or whose time is no instant, as a 400. The console shows the first page with **Load later sends** and **Load older facts**, a failed page saying so under the rows already read, with Try again; the Memory heading counts every fact from `total`.
- 2026-12-19: **A WhatsApp number's chats are read a page at a time** (`design/channels/answering-on-telegram-and-whatsapp.md`, 2026-12-19 line): `GET /v1/whatsapp/accounts/:id/chats` takes `tab`, `by`, `q`, `page` and `limit` (25, up to 100) and answers `{ data, meta: { total, page, limit, totalPages, facets } }`, the facets being each tab's count with the words, each "who answers" count with the words and the tab, the number's chats and those answered; the seen, known and allowed chats are merged, searched (`ILIKE`, `%` and `_` literal) and ordered in SQL, with the chat's id breaking ties. The owner's own chat is a row of that page (`isOwner`), counted like the rest, and is found by its number rather than the word "You". Routing reads the chats it names by id. Settings → WhatsApp keeps its tabs, search, filter, pager and Clear in the address and draws the API's counts; a bot's Gateways reads the first 100 groups and people it answers with "*n* more", and Add chats searches the API. Replaces the whole list cut at the 1,000 most recent chats (and the 1,000 known chats read), past which a chat could be neither seen nor routed.
- 2026-12-19: **The automations, bot routines, watched repositories and review sessions are read past their caps** (`design/automations/automations.md`, The sidebar; `design/bots/bot-routines.md` §7; `design/pull-requests/pull-requests.md`, Watched repositories; `design/analytics/analytics-tabs.md`, Review sessions): `GET /v1/automations` and `GET /v1/automations/routines` answer one page (`status`, `trigger`, `q`, `page`, `limit`: 25, up to 100) with its total, each status pill's count and the facets, filtered, searched (`%` and `_` literal) and ordered in SQL; `GET /v1/bots/:id/routines` answers a page, and with `order=next` the routines with a run coming, the soonest first, then the paused; `GET /v1/pulls/repositories` takes `watching` and `q` and answers a page by name; the review-sessions figures walk every review of the period, 500 at a time, and `complete` goes. The tabs page in the address and draw the API's counts, the sidebar, a bot's Routines tab and Settings → Watched repositories **Load more** with Try again, the pickers search the API and say "*n* more", the Calendar walks the scheduled automations and says when it stopped short, `opp automations list` walks every page and `list_automations` takes a page. Replaces the whole lists the console narrowed, counted and sliced in the browser, and the newest 500 review sessions.
- 2026-12-19: **The sessions sidebar keeps the live set whole and pages and searches the deleted sessions on the API** (`design/console/screens.md`, Sidebar): at the owner's word, as Linear, Slack and GitHub do. The live set (every session not resolved) stays one whole read, `GET /v1/sessions?resolved=false` walked by cursor, grouped, filtered and searched in the browser, since it is bounded by what is running. The resolved ones, which the sidebar never listed (2026-10-11), get a folded **Deleted** section below the projects that reads `resolved=true` 25 at a time by cursor, with Load more and the API's total from the first page; `GET /v1/sessions` takes `q` (name, project name or a checkout's repository, `ILIKE` with `%`, `_` and `\` literal, NUL dropped, 200 characters at most), which the sidebar's search sends once typing settles, opening the section on its matches. `opp sessions list` and the MCP server's `list_sessions` ask `resolved=false` for open sessions instead of `state=open`, which left out starting and failed ones.
- 2026-12-19: **The pull request queue is stored and paged in SQL** (`design/pull-requests/pull-requests.md`, "Update 2026-12-19: the queue is stored, and paged in SQL"): at the owner's word, the open pull requests of the watched repositories are kept per workspace in `pull_request`, kept current by GitHub's webhooks (each pull request they name is read again alone; a close, or a merge from the console, takes it out at once) and a reconciling read of each repository every 5 minutes and when it is watched, which walks every open pull request a stretch a pass and removes what it did not list only once the walk is complete, with `pull_request_repository_sync` saying when each was last read whole. `GET /v1/pulls` answers one page (`scope`, `lane`, `q`, `page`, `limit`: 25, up to 100) as `{ data, meta }` with each scope's and lane's count, searched (`%` and `_` literal) and ordered in SQL, and says `syncedAt`, or `syncing` while a repository has not been read whole, in place of `items` and `filling`; it asks GitHub nothing. The Inbox walks every page of the scopes it shows and says when the queue is still being read. Replaces §6's live queue, one GraphQL search cached for a minute and read whole on every request.
- 2026-12-19: **No reader holds the whole task list** (`design/plan/plan-product.md`, "No reader holds the whole task list"): `GET /v1/tasks` answers one page in board order, `{ data, meta: { total, limit, nextCursor } }` (50 unless asked, 200 at most), by a keyset cursor on `(status, rank)` that refuses one it did not issue as a 400, narrowed in SQL by project, milestone, session, due window, columns, blocked, awaiting triage and a To do day in the reader's zone; `GET /v1/plan/breakdown` counts the tasks per project and milestone. The filter menus, the milestones timeline, To do and its counts, Add tasks, the Calendar, the Inbox, a project's page, the task dialog, Start session and the phone's board and task screen each ask for what they draw, a walk stopping at 2,000 tasks and saying so, as does a page that fails; `opp tasks list` walks with that bound and says when it stopped short, `list_tasks` takes a page. Replaces the whole list every one of them read; the API's plan summary still reads it on the server.
- 2026-12-19: **The stored queue's walk lists each page once and reads every pull request again each walk** (`design/pull-requests/pull-requests.md`, "the queue is stored"): the ones a stretch leaves to fill are kept by number and filled 5 a pass, a minute apart, before the next stretch is listed, instead of the stretch being listed again every 15 seconds to reach them, which on the REST fallback could spend some 7,200 of an installation's 5,000 requests an hour; and a pull request at its listed version is skipped only when it was read earlier in the walk or within 15 minutes before it began, since GitHub moves no `updated_at` when checks finish or mergeability changes, so such a change shows within about 20 minutes. On the REST fallback a pull request costs about 12 requests an hour, one repository at most about 1,200, and an installation carries about 400 open pull requests under its 5,000; past that the walk stops on GitHub's rate limit, keeps its rows and the pull requests it has still to read, and tries again 15 minutes later, never ending whole while one is left; a pull request whose files, checks or reviews GitHub refused for its rate limit counts as refused; a read that fails, in whole or in part, is tried 3 times, then stored as far as it was read.
- 2026-12-19: **The Inbox's list is headed as a sidebar list and its place sits in the page bar** (`design/console/inbox.md`, No sidebar). From 768px the list's 48px head with a large title and full-width rules becomes the sidebar's list head (as Sessions'), its rows inset and rounded, and the deck's own toolbar under the page bar folds into the page bar, which the Inbox now draws (`bar: 'own'`): "1 of N" and the progress hairline beside the sidebar toggle. A phone keeps its head and toolbar. The owner asked: the Inbox had "the ugliest header between all the sessions".
- 2026-12-19: **A skill written elsewhere is installed into a bot after a scan, and keeps its source** (proposed; `design/bots/installed-skills.md`), from issue #1350 and Hermes Agent's skills guard. This narrows `design/bots/bots.md`'s "not built" registry. The catalogue (where the person looks: the trusted repositories, ClawHub, skills.sh, a GitHub address or an upload) is apart from trust (how findings are handled; every source is scanned). Smithery is left out (its skills API's documentation is gone since Arcade bought it) and so is Tessl (its terms forbid automated access, so its rating is not shown). An installed skill is an ordinary `bot_skill` row of the person's, per bot, that stays theirs whoever edits it while it has an origin; its origin is pinned to a commit, a ClawHub version or a hash in `bot_skill_origin`, its other files are in `bot_skill_file`. Trusted, as data: the ten vendor repositories Hermes trusts, `openclaw/openclaw`, `NousResearch/hermes-agent`, `garrytan/gstack` (exact repository, never a fork) and the workspace's own sources in `bot_skill_trusted_source`; everything on a hub, Grok community repositories and Muse are not. A community source with a high finding, or any dangerous verdict, needs Install anyway (unlike Hermes, the person may accept a dangerous one). Every bot reads an installed skill through `use_skill`, a `host` bot included, since a home holds no skill files (#1351); bundled scripts run only in a session. A bot may later suggest an install, as a card the person confirms.
- 2026-12-20: **The runs list answers the paged shape, and no offset list takes a page past 1,000,000** (`design/automations/automations.md`, The overview): `GET /v1/automation-runs` answers `{ data, meta: { total, page, limit, totalPages }, counts }`, as `GET /v1/automations` does, in place of `{ items, total, page, limit, counts }`; the Runs tab, an automation's runs and the Inbox's failed runs read it, the bots' `run_history` tool reads the query, not the wire, and is unchanged. Every list built on the shared `paginationSchema`, and the runs list, refuse a `page` past 1,000,000 (`PAGINATION.MAX_PAGE`) as a 400: a reviewer found a huge `page` reached Postgres as an `OFFSET` it could not read and answered a 500. A million pages of the largest limit is 100 million rows, past any list a workspace holds.
- 2026-12-20: **One walk, one To do day rule, one read for a project's page** (`design/plan/plan-product.md`, "No reader holds the whole task list", Update 2026-12-20): at the owner's review. The page walk is one pure function in `@oppenheimer/shared/paging` that the console and `opp tasks list` both call, with one bound (`TASK_WALK_PAGES_MAX`, 10 pages of 200); which tasks are on a To do day is `todoReasonsOf` in `@oppenheimer/shared/plan`, which the console draws by and the API's `todoDay` SQL is held to case by case against Postgres, replacing a SQL predicate and a console rule that each decided it; a project's page reads `GET /v1/tasks?blockedOrDoing=true` once and splits it, replacing two walks merged with "blocked wins".
- 2026-12-20: **A walk of the stored queue that resumed from a REST page removes nothing** (`design/pull-requests/pull-requests.md`, "the queue is stored"): the REST listing's cursor is a page, an offset, and resuming a page early covers only 100 pull requests closed between two stretches; past that one still open could go unlisted and the end of the walk deleted its row. Such a walk now ends read whole without removing what it did not list, which stays until a GraphQL walk (a keyset cursor) or a webhook takes it out; a REST listing read in one stretch still removes. Found in review.
- 2026-12-20: **A pull request the stored queue's walk could never read keeps the walk from ending read whole** (`design/pull-requests/pull-requests.md`, "the queue is stored"): one whose read failed 3 times with nothing of it read used to leave the walk, which then ended whole, removed what it did not list and called the repository synced, so the queue showed no warning while GitHub listed an open pull request never stored. It is now kept in the walk, given up on: the walk ends without `syncedAt` and removes nothing, `GET /v1/pulls` says `pull_requests` `failed` in `unreadable` (no new field), and the next walk tries it first, once more, until GitHub answers. Found in review.
- 2026-12-20: **A pull request stored with a part GitHub said "not now" to is not fresh** (`design/pull-requests/pull-requests.md`, "the queue is stored"): a webhook's read, or a walk that gave up on one, stored a row whose files, checks or reviews GitHub refused for its rate limit or failed to answer, and stamped it read, so the walks skipped it at its version for up to about 20 minutes after GitHub answered again. Such a row is now read again by the next walk; a part GitHub refused for good (no access to checks) still counts as read, so the walk does not spend the bucket on the same answer. No migration: the row's stored gaps say it. Found in review.
- 2026-12-20: **The projects, milestones, bots and an installation's repositories and branches are paged and searched on the API** (`design/foundations/control-plane.md`, Projects and GitHub; `design/plan/plan-milestones-stats-accounts.md`; `design/bots/bots.md`, Decided): `GET /v1/projects` and `GET /v1/milestones` answer a keyset page (`{ data, meta: { total, limit, nextCursor } }`, 50 unless asked, 100 at most) searched by `q` in SQL (`%` and `_` literal, NUL dropped, 200 characters at most), and `GET /v1/milestones/{id}` reads one; `GET /v1/bots` and `GET /v1/bot-groups` answer a numbered page in the Employees and sidebar order; `GET /v1/installations/{id}/repositories` (with `ids`) and `…/branches` answer a page cut by the API from GitHub's whole listing, which GitHub cannot search, the repositories cached a minute as before and the branches read live when a picker opens and reused for a minute by its search. The pickers ask the API as the reader types, say "*n* more" and when a read failed, with Try again, and show a picked item off the page by its id; the lists the sidebars draw walk at most a thousand rows and say when they stopped short; `opp`, the MCP server and the bots' `list_projects` and `list_bots` page and search. Replaces the whole lists every reader held. The hosts, a bot's documents, the reader's devices, the analytics breakdowns and the fixed lists stay whole.
- 2026-12-19: **Bots run on our own TypeScript agent loop, not on the agent SDKs** (proposed; `design/bots/engine.md`, issue #1342, agreed with the owner after comparing the loops of Claude Code, OpenClaw and Hermes Agent with ours). The SDKs' limits shaped the product: history flattened to 24,000 tokens of text with tool results cut to 300 characters, steering glued onto a tool result, a dead worker failing the turn, two providers behaving differently. The loop runs in the API first, in a package (proposed: `@oppenheimer/backend-engine`) with no server-only dependency, so it can later run on a host; the runner only executes host work. One bot, one computer: the model never sees or picks a host, and the API routes every file and shell call to the bot's home host. Few tools, few inputs, errors that say what to do next. Models are reached through a `ModelProvider` port with one adapter per wire format (Anthropic Messages for Anthropic, GLM and DeepSeek; the OpenAI ones for Gemini and xAI, proposed as Responses for OpenAI, ChatGPT and xAI and Chat Completions for Gemini) over a `Transport` port, every error mapped onto six kinds. The turn is a state machine behind the existing `BotEngine` port; one inbox per conversation sets each message's mode by policy (steer, collect, interrupt, queue); compaction summarizes in the background from about 60% of the working window; a `FailoverPolicy` decides retries, keys and fallback models; a conversation becomes an append-only log in Postgres. No code is copied from Claude Code; OpenClaw's (MIT) is not adapted unless the owner says so per piece. Claude subscription sign-ins keep the Claude Agent SDK engine (an open question in the issue; the default taken), and each provider moves behind a switch, its SDK path deleted once it passes the bot evals. Replaces 2026-10-15's "the engines are the Claude Agent SDK and the OpenAI Agents SDK".
- 2026-12-19: **The engine note takes in what was decided after the issue** (proposed; `design/bots/engine.md`, from the bots' prompt rewrite in #1351 and #1352, and the owner's answers to its open questions): a `host` bot becomes a bot of the new engine whose file and shell tools run on its home host, its memory, skills, persona and job move to Oppenheimer's database and its home stays a work folder, and Claude Code in the home goes away once its provider has moved (`design/bots/bot-homes.md` changes with it); "the model never picks a host" covers the bot's own files and shell, while sessions start where the work belongs, cloud first; notes from Oppenheimer are messages of their own, each part sent only when it changes and compacted to its latest; the tool surface is Code Mode first (QuickJS, persisted cells that resume on any worker, an approval ends the turn and resumes through `wait`, person-facing tools direct) with provider tool search as the per-model fallback; approvals follow the permission preset and nothing else; watching a session runs no turn without new activity and backs off from 10 to 60 minutes with a one-day ceiling; skills get a background review and a curator. The owner answered the note's open questions: the loop is our own code written from the design, no OpenClaw code adapted, and Claude subscription sign-ins stay on the Claude Agent SDK. Replaces the note's "the `host` runtime is not touched".
- 2026-12-19: **Bots move to their own loop workspace by workspace, through a flag** (`design/bots/engine.md` §9, layer 3, built): the turn runs as a state machine in `@oppenheimer/backend-engine` behind the `BotEngine` port, and the variant flag `bot_engine` (`sdk` by default, `own`) picks the loop per workspace. A turn on a Claude subscription's token or on the bot's host stays where it runs. On `own` the prompt promises no engine tools (web search, a to-do list), which that loop does not offer yet, and a turn neither compacts nor retries a refused call until those layers land. The bot evals gained `BOT_EVAL_ENGINE=own` to run their cases on it.
- 2026-12-19: **A ChatGPT sign-in stays on the OpenAI Agents SDK, like a Claude subscription's token** (`design/bots/engine.md` §8 and §9, from the review of layer 3): it is a subscription, and that engine reports the plan's usage windows, which the own loop does not read yet. A turn on the bot's host is sent as an SDK turn whatever `bot_engine` says. Until the `FailoverPolicy` lands, `own` loses the SDKs' retries of a passing 429, 529 or network failure, so it stays off real workspaces until then.
- 2026-12-20: **The own loop retries a failed model call that showed nothing** (`design/bots/engine.md` §6 and §9, layer 4, taken ahead of the session log because `own` could not reach a real workspace without it): a rate limit and a dropped connection up to four times, an overload up to three, after 1, 2, 4 and 8 s spread by ±20 %, or until the time a rate limit names if within a minute; past that the turn fails with the time for the caller to wait. Out of credit, a refused key and a stream that had handed out a tool call are never resent. The next key and a fallback model follow.
- 2026-12-19: **The bots' system prompt is rewritten section by section, in a locked order** (`design/bots/bots.md`, Decided; #1351). Each section was compared with Claude Code, OpenClaw, Hermes Agent and OpenBot and rewritten in plain words, the general idea first; designs taken, no text copied. The fixed part comes first so the provider's cache keeps it: who the bot is (a teammate that works as an orchestrator), how work is organized, doing the work, how it delegates, working with sessions, how it talks, what it remembers, when something breaks, what it can do, the rules. "How a turn goes" and "Check before you report" are folded into them. What changes in behaviour: repository work goes to a cloud session by default, a host only when cloud is not ready, the person asks, or the work needs that machine; a memory note is written as a fact, not an order (the dream rewrites them so too); and the bot may tell the person which model it runs on, keeping its instructions and the person's setup to itself with anyone else. "Agents", not "coding agents": sessions are not only for code. Skills, the home, getting started, the documents and the turn's notes follow in the next layers of #1351.
- 2026-12-19: **A bot's memory, skills, persona and job live in Oppenheimer's database; scripts, projects and outputs live on its host** (`design/bots/bot-homes.md`, revision at the top; #1351). Reverses bot-homes' open question 2 ("files on the host, the only source"): memory and skills kept as files in one home are seen by no teammate and no console, and go with the host. A home keeps what a program needs beside it. Moving existing homes, offering the memory and skill tools on a home turn and rewriting the home's manual to the locked "Your computer" text are #1357; until then a home turn keeps them as files. In the same stack, the skills section, getting started (a friendlier first day: the bot suggests a name with character, does real work first, keeps what it is told in that turn) and the documents block (persona, job, about the person, what it remembers, last before the conversation) take their locked texts.
- 2026-12-20: **`sessions_start` keeps the batch and the two places' permissions apart** (`design/bots/bots.md` §4.2, issue #1352). Several cloud sessions are one `sessions_start` call with `sessions` (2 to 10 on one card, started side by side, each keyed by its place in the batch), as `start_cloud_sessions` was; an old batch card runs as that batch. Its permission is kept per place, `sessions_start:host` and `sessions_start:cloud`, so an Allow, a grant or an Off for one place never reaches the other; migration `RenameBotTools` merges old settings into one only where every merged tool had the same Allow, keeping Off, then Ask, and dropping an Allow some lacked. `task_id` needs `tasks:write` on the turn's credential.
- 2026-12-19: **A bot's approvals follow its permission preset and nothing else** (`design/bots/bots.md` §4.3 "Full access", §4.2 "Using a computer" and "Signing in and submitting"; `design/bots/artifacts.md`; #1352): the owner, "If I choose YOLO we go YOLO". Under Full access no tool raises a card, including the four that asked under every preset (`submit_in_browser`, `share_artifact`, `send_mail`/`send_draft`, `schedule_mail`); they still run only the call as checked, never the model's input as given. A tool the person set to Ask, and an ask rule, keep asking under any preset. Under Ask and Auto, `use_computer`'s step that sends, buys, deletes or publishes says so in `commits` and is a card of its own, past the screen's grant, like a browser submit. Replaces 2026-11-29's "card-only, per call, every preset" for `submit_in_browser`.
- 2026-12-19: **A bot babysits a session without spending tokens on nothing** (`design/bots/bot-subscriptions.md` §3, "When", "No look without new activity", "A ceiling", "Cloud sessions are watch-only"; `design/bots/bots.md`, `wait_for_session`; #1342 "babysitting", #1352): events stay the main signal; a regular look wakes the bot only when the session moved since the last one, else no turn; looks back off 10, 20, 40, then 60 minutes and start over on activity; after a day with nothing new the bot tells the person once and the looks stop; cloud sessions are watch-only (no `send_to_session` or `answer_session`; the bot gives the link). `watch_session`'s `check_in_minutes` is cut, since `check_back` does timed looks, and `wait_for_session` is narrowed to 60 seconds, once a turn. Replaces 2026-11-10's six checks every ten minutes and the look the bot asks for.
- 2026-12-19: **A bot makes and runs automations** (`design/bots/bots.md` §4.5; #1352, decisions 6 and 7): `automations_create` and `automations_run`, over the API's create-automation and run-automation commands, ask under Ask and Auto like other writes; an automation at full permission is a card of its own there. The rule both descriptions state: a routine is a turn of the bot's own, an automation runs an agent in a session. The proposal's paused and hourly-cap refusals for `automations_run` are not built: the command runs while paused and outside the cap, as the console's Run now does.
- 2026-12-19: **A bot's skills are reviewed after a turn with real work, off the conversation** (`design/bots/bots.md`, Skills, "Reviewed after a turn"; issue #1342, from Hermes Agent's background review). A job beside the dream rereads the conversation and asks the bot's own model, with no tools, for one change: fix the skill followed (a correction is the strongest reason), extend one that could grow, and only then save a new one. It changes only the bot's own skills, never the person's (nobody is there to say they asked), never with a secret, and only through `save_skill`/`patch_skill` set to Allow; it shows in the usage card as "skill review" and says nothing in the chat. The bot's own Skills section gains the owner's two sentences on broad skills first and fixing on a correction. Not built yet: the curator.
- 2026-12-19: **A bot's skills are curated while it is idle, and the person can pin one** (`design/bots/bots.md`, Skills, "Curated while idle" and "Pinned and archived"; issue #1342, from Hermes Agent's curator). Once a day at most, 30 minutes after a turn, the dream's worker archives the bot's own unpinned skills unused for 30 days and asks the bot's own model to merge the ones that do the same kind of task (at most three merges, the merged-away ones archived). It never deletes, never touches the person's or a pinned skill, writes only over the skill as read, and runs only with `patch_skill` on Allow. `bot_skill` gains `pinned`, `archivedAt` and `lastUsedAt`; an archived skill is out of the prompt and the `/` menu, restorable in Settings, and still counts toward the 50. Spend shows as "skill tidy".
- 2026-12-20: **A new bot keeps the name it came with** (`design/bots/bots.md` §1, Getting started): the owner, reading the first-chat eval's replies, found a bot proposing names for itself ("Bruno, o Chispa") odd. The welcome introduces the bot by its physicist's name and says in a few words the person can call it something else; it suggests no other name. Replaces 2026-11-15's "suggests a name of its own". The `bot-first-chat` eval names its bot Feynman, as production would, instead of the old default Juno.
- 2026-12-20: **The sessions sidebar does not show deleted sessions** (`design/console/screens.md`, Sidebar): at the owner's word, "the deleted sessions are deleted and must not be shown". The folded Deleted section of 2026-12-19 is removed from the console, with the hook and the repository read only it used; the sidebar's search runs over the open sessions only, and "No open sessions match" is "No sessions match" again. The API keeps `resolved=true` and `q` on `GET /v1/sessions`.
- 2026-12-20: **A first task still ends with the bot introducing itself** (`design/bots/bots.md` §1, Getting started): the owner, reading the `work-first` eval, chose that a new bot whose first message is real work answers it and then, in the same reply, says its name and asks what to take on, even when the answer is complete. As "one light line about getting to know each other" it was left out in two runs of three; with the plainer wording, five of five.
- 2026-12-20: **What no connector reaches goes to a session on a host** (`design/bots/bots.md` §4.2, the system prompt's "What you can do"): the owner, from a chat where a bot asked for a bank budget could only say it had no tool, asked that bots tend to use sessions. A bot that can start one now offers first a session on one of the person's hosts for what only their computers reach (a bank, a calendar, a site they are signed in to, their files), or starts it when the ask is clear; with no host online it asks them to connect one or turn it on. It no longer asks them first to fetch the data themselves. A connector that reaches it (Gmail) still comes first. `pnpm eval:bot-no-connector` holds it: 9/21 before, 21/21 after.
- 2026-12-20: **A reaction alone can be the answer, and a short "okeys!" starts no work** (`design/channels/answering-on-telegram-and-whatsapp.md` §4, "Reactions"; the prompt's tone and `react`): the owner, reading the bot-react eval, where a joke about 412 invoices got a new mail search and a long apology, said "maybe just reacting with an emoji is okey". A channel turn whose reaction landed and that wrote no words after it sends nothing more (before, "Done, with nothing to say here"); a short "okeys!", "thanks!!" or joke in answer to the bot gets one short line and no new work. The prompt still asks for a line with the reaction (2026-11-25): told to write nothing, the model narrated the reaction ("I reacted with ❤️"). `pnpm eval:bot-react` now checks no new work, a short reply and no talk about the reaction, with stubs that answer as real tools: 24/25.
- 2026-12-22: **Opus 5.6 leads Claude Code's models, and Opus 5.5 stays the default** (`design/console/screens.md`, "What each agent offers"): the owner asked for Opus 5.6 in the session picker and in the bots. Both Opus models are current, not one behind "More models", since the default belongs in the first list; "opus" said to a bot now means 5.6. The default waits for the owner's word because 5.6 needs 30-day data retention, which 5.5 does not. OpenCode, Pi and Oh My Pi offer it too; Antigravity does not list it yet.
- 2026-12-22: **A WhatsApp number or a Gmail account that disconnects is an Inbox item** (`design/console/inbox.md`, "A number or an account that disconnects"): the owner asked to be notified when either drops; before, only its Settings row said so. The Inbox is where the console tells you things since browser notifications went (2026-12-03), so it lands there, live, and leaves by itself once the connection is back. An offline host is not a drop. No email or phone push.
- 2026-12-22: **Sonnet 5.6 takes Sonnet 5.5's place in Claude Code's models** (`design/console/screens.md`, "What each agent offers"): the owner asked for Sonnet 5.6 in sessions and in bots, the same day as Opus 5.6. Sonnet 5.5 moves to the head of "More models", as Fable 5.1 did, since nothing defaults to it; what was saved on it still runs on it. "sonnet" said to a bot now means 5.6. It needs no 30-day data retention, unlike Opus 5.6. OpenCode offers both the same way; Pi and Oh My Pi list current models only, so there Sonnet 5.6 replaces 5.5, and what was saved on 5.5 keeps its model but falls back to the CLI's own effort. Antigravity does not list it yet.
- 2026-12-23: **The bots' loop is a general-purpose SDK that runs in a browser and in Node, not a backend package** (`design/bots/engine.md` §1): at the owner's word, the engine and the bot turn over it moved to `packages/agents-sdk` (`@oppenheimer/agents-sdk`), which depends on nothing, Node included, and can be packed and versioned alone. A page runs a turn on a model gateway its host hands in, so no provider key is in browser code. `@oppenheimer/backend-engine` and `@oppenheimer/backend-agents/sdk` stay as re-exports. What a turn does in the API is unchanged, and nothing is published yet.
- 2026-12-23: **Opus 5.6 is the default, and Opus 5.5 moves under "More models"** (`design/console/screens.md`, "What each agent offers"): the owner no longer needs Opus 5.5 in the picker's first list, for sessions or bots, and chose Opus 5.6 as the default in its place. Replaces 2026-12-22's "Opus 5.5 stays the default". It holds for Claude Code, bots on Anthropic, OpenCode, Pi and Oh My Pi. A session, bot or automation saved on Opus 5.5 still runs on it; a bot that picked no model moves to 5.6. An account on zero data retention is refused Opus 5.6 and has to pick another model. Pi and Oh My Pi get a "More models" of their own (Opus 5.5, Sonnet 5.5, Fable 5.1) instead of dropping earlier generations, so what was saved on those keeps its effort. Antigravity keeps Opus 5.5 and Sonnet 5.5, the newest Claude models it lists.
- 2026-12-23: **A forked Codex conversation counts only its own work, and a better count can replace a stored one**: the owner asked for analytics they can trust. A fork or a subagent given its parent's history starts from the parent's running total, and its file may open with the parent's lines, so the parent's tokens, tool calls and plan reading were counted again; and tokens Codex wrote to the cache were counted as plain input. The runner now leaves both out, and its report says how it was counted (`counting`), so a corrected, lower total replaces the stored one instead of losing to "keep the greatest". Sessions closed before the runner updates keep their old figures, since nothing reads their files again.
- 2026-12-23: **The price table covers every model the bots, Codex and Antigravity offer**: the owner asked that Analytics price every model, Gemini 4 Neon included. Each row is written by hand from the provider's own pricing page with its date, not generated from a third-party list; a model with no published price stays "no price". DeepSeek is priced off-peak, and Gemini 3.8 Flash at the price that starts on 2027-01-01, since the table holds one price per model. Antigravity sessions report no tokens yet, so its models show a cost only for bots until its transcript is metered. A bot on OpenAI also records its cache writes now, which GPT-5.6 and later charge at 1.25 times input; turns from before that keep them as plain input.
- 2026-12-24: **The chat sends Claude Code every message as a paste, one line too** (`design/sessions/terminal-and-chat.md`, "Typing in the chat"): a long line typed as keys stayed in its prompt, unsent, whenever the network delivered the words and the Enter together (seen on 2.1.358 at 300 characters and up; the same line as a paste was sent every time, and slash commands still run). As Codex and Antigravity already had it.
- 2026-12-24: **In a session's chat, work reads at the reply's size and edge, with no glyph** (`design/sessions/terminal-and-chat.md`, "Work and words are one column"): the owner's comparison of the chat today and as it should be found the small indented lines with glyphs harder to read than the terminal. Replaces 2026-10-21's "a group wears the glyph its calls share"; the calls inside an open run keep theirs. The same comparison set the interface in Inter on every platform, with bold inside a reply at 550 and inline code in its own ink with no fill (the design system's `AGENTS.md`).
- 2026-12-24: **A session being created is saved, so a runner restart does not lose it** (`design/runner/runner.md` §8 and §12): it used to be held in memory only, so a runner killed or updated mid-create left a terminal nobody owned and lost the first task. The record is still never listed or reported to the control plane; Restart, or the create sent again, finishes it. A create that failed on its own is still forgotten whole.
- 2026-12-24: **A bot answers in the language it is written to in, over a saved preference** (`design/bots/bots.md` §4.1): with a note that the person prefers English, "Hola!" and every Spanish line after it were answered in English. A language asked for in the chat, or set by the bot's job, still decides; then the language of the person's messages; a note only when those show none. Replaces the reading of "write to me in Spanish" as a standing order. The `bot-language` eval holds it: 15/39 before and 54/54 after on Opus 5.6.
- 2026-12-24: **The bots' loop has one old name left, not two** (`design/bots/engine.md` §1): `@oppenheimer/backend-engine`, kept on 2026-12-23 as a re-export of `@oppenheimer/agents-sdk`, is removed, because nothing imported it. `@oppenheimer/backend-agents/sdk` stays; the API imports it.
- 2026-12-26: **The console calls none of React's effects outside a few shared hooks** (`.agents/rules/frontend-architecture.md`, "No effects"): at the owner's word, "ban it, with a few shared hooks". What was an effect is derived in render, done in the event handler, or one of seven hooks: `useGlobalEvent` and `useElement` in the design system, `useSubscription`, `useTimeout`, `useLatest`, `useOnUnmount` and `useOncePer` in the kernel. `pnpm check:structure` refuses the call anywhere else in `apps/web` and its packages. Replaces the rule that an effect lives in a `hooks/` file and names what it synchronises with, which still holds for the phone app.
- 2026-12-27: **One process on a host changes its sessions** (`design/runner/runner.md` §11): the daemon while it runs, so `runner sessions create|restart|close|window`, `unpair` and `uninstall` ask it over the local socket, and a command typed with no daemon takes the same lock and does the work itself. Each command used to work in a process of its own, beside a daemon that did not know a session made that way and heard of one closed only later.
- 2026-12-27: **Each session on a host is a file of its own** (`design/runner/runner.md` §11 and §12): `state/sessions/<id>.json` replaces the one list, which a single bad write could empty. A damaged file costs one session, restored from the list, which is still written so that a rollback finds its sessions; it goes once no rollback can reach a version that reads only it. The file names the machine's boot, so a reboot is no longer guessed from a modification time.
- 2026-12-27: **A stop or a close ends a session's create at once** (`design/runner/runner.md` §4 and §12): it used to wait behind the create, so deleting a session stuck in a clone did nothing for as long as the clone lasted, and then started its agent only to end it. A create cut short by a stop is finished by Restart, first task included; by a close, what it made is removed, unless there is work in it: that is pushed, or refuses the close, as for any session. The runner reports no failure for it.
- 2026-12-27: **A session is looked at as soon as its agent reports** (`design/runner/runner.md` §9): the runner looked at every session each 10 s, though the agent's own word was on disk at once, so "needs you" came up to 13 s late. The slow look stays, for agents that report nothing. Watching the folder with file events was not taken: it misses some, and costs a descriptor per file on macOS, where asking for the folder's date costs next to nothing.
- 2026-12-27: **Sessions started together get ready together** (`design/runner/runner.md` §5): they waited for each other's fetch and checkout, so the tenth on one repository was ready after 5.5 s on a connection with a 0.4 s round trip, now 1.6 s. They share a fetch and write their files side by side, four checkouts at a time on a host. Clones are not limited: a few slow ones would hold up a session on a repository that is already there.
- 2026-12-27: **The runner says in its log how each command ended, and a bug in one no longer ends the runner** (`design/runner/runner.md` §10 and §12): one line for each command off the link, with its type, session, wait, length and outcome, not the prompt or file it carried. A panic in a command fails that command; stopping the runner instead would cut every terminal on the host for a bug one session met, and a command sent again after a reconnect would do it again. A crash the runtime cannot survive is kept on disk for the next start to report. The runner rotates its own logs, since launchd and systemd do not rotate a file they append to.
- 2026-12-27: **`runner doctor` says what is wrong with a host** (`design/runner/runner.md` §2 and §10): named findings with a code, since when, and what to do, from the running daemon or, with none, from the command itself. `runner status` stays the inventory and keeps its exit code; the doctor exits 1 when something keeps the host from being used. Its report file is written on the host and sent by nobody but the person: it names folders, accounts and sessions.
- 2026-12-27: **A host's card says what is wrong with it** (`design/console/screens.md`, Settings → Hosts; `design/foundations/protocol.md`, `host.diagnose`): the checks of `runner doctor` are asked over the link when the page is opened, and only problems are drawn, so a card with nothing on it is a host that is well. The answer is not stored: what was true of a disk an hour ago would be read as true now. The runner's words come with a code, which the console words in the person's language; a code newer than the console shows in the runner's own.
- 2026-12-28: **The runner has no HTTP service of its own** (`design/runner/runner.md` §2 and §3): the owner chose to remove `runner serve`, the template's API on a TCP port, with its API keys, service tokens, Postgres store and container image, and the `runner` service of the production compose file. Nothing called it: a host's runner holds its outbound link and answers its own commands on a Unix socket. The Go modules only it used (`auth`, `config`, `health`, `postgres`, and the hub in `ws`) went with it. `pnpm dev:mvp` starts the API and the console; a runner is paired as on any host.
- 2026-12-28: **A stop is owed until the host carries it out** (`design/foundations/control-plane.md`, "A stop is a decision the host still has to carry out"): replaces "the control plane will not dispatch a stopped session again, so stopping is the fact". A stop its host missed is sent again at the next hello or heartbeat, a session stopped before its host started it stays stopped until someone presses Restart, and one that reads stopped while its host runs it, with no stop owed, is recorded running.
- 2026-12-28: **A bot written to from WhatsApp, Telegram, Slack or MCP uses its owner's time zone** (`design/bots/bots.md`, "The system prompt does not change from turn to turn"): the zone of the last message they sent any bot from the console or `opp`. Replaces "UTC when none comes", which saved "every day at 9" at 9 UTC; UTC is now only for someone who never sent one. The card that approves a schedule names the zone. Routines already saved in UTC keep it.
- 2026-12-28: **OpenCode's sessions are counted in Analytics**: the owner said yes to it, after Claude Code and Codex. The runner reads each reply's tokens and calls from the local API the chat already reads, not from OpenCode's database, whose tables move between its versions; so a session is measured each minute while its OpenCode runs and once more before a stop or a close (which waits for it 5 seconds at most), and what it did in the last minute before it quit on its own is counted only if it is restarted. Subagents count, a fork's copied replies do not. Only conversations the session's own OpenCode was heard working in are counted. In a worktree the session owns, one nobody heard is found by its folder; in a folder of the person's it is not guessed. Cost is ours, at list prices, not the figure OpenCode writes, which is zero on a plan. OpenCode Go's limits are not read: that needs the person's key, and waits for their word.
- 2026-12-28: **An update is healthy once the runner reaches the control plane, not once it has been up five minutes** (`design/runner/runner-install-and-update.md` §5): a version the control plane does not take was closed as healthy with its host offline. After the five minutes, a link that lasted a minute closes the update, and five tries in a row that the version fails itself (refused by the control plane, or by a bug) go back to the one before. A control plane that cannot be reached says nothing about the version, so the update stays open, without counting reboots against it and without holding back the next release.
- 2026-12-28: **A runner that is stuck ends itself, and a bug in a background job ends only that job** (`design/runner/runner.md` §12): the service manager restarts a runner that ended and knows nothing of one that hangs, so a start or a link that stands still for five minutes is ended as a crash is, with every goroutine's stack kept. A panic outside a command ended the process and cut every terminal on the host; now it closes the terminal, tunnel or link it was serving, and a loop is started again, later each time.
- 2026-12-28: **Keys typed as the connection drops are sent once it is back, each one once** (`packages/frontend/consumer`, `typed-keys.ts`): they were lost, those on their way and those typed until the terminal was back. The runner counts what a browser's terminal typed, across its attachments, and says so on each attach; the console sends the rest. A new attach of the same terminal ends the one before, so no late key lands twice. All of the rest goes or none of it, and only within 30 seconds: an older Enter could answer a question the reader never saw, and the end of a command without its middle is another command. So a runner that does not count, or that restarted since, is sent nothing that follows keys it cannot account for, and what the terminal says by itself (the mouse, the focus) is never sent again.
- 2026-12-28: **Only a superadmin changes a superadmin's account.** An `admin` could delete or ban one, set its password, or read its session tokens on Better Auth's own route, and so sign in with the rights kept from an `admin`. The owner chose to refuse it on every route. What an `admin` may do to other accounts, other admins' included, is unchanged.
- 2026-12-28: **What a superadmin may do comes from the `superadmin` role alone, which only a superadmin edits** (follows from the line above): a rule that denies, in the `user` or `owner` role or in one of a workspace's own, no longer reaches a superadmin. An `admin` could take the whole API from all of them with one.
- 2026-12-29: **A bot a host refuses over a switch asks for that switch by itself** (`apps/api/src/bots-chat/application/hosts/bot-host-switch-fix.policy.ts`): replaces "the refusal tells the bot to call `set_host_settings`", which left it to the model and to the turns offered that tool. The card asks for the narrowest change, only this once, and is raised on any run of the bot's but one sent with an API token; a token's yes to it, or to any tool kept to the owner's own turns, runs nothing. Under Full access, on the owner's own message, the bot still turns it on with no card.
- 2026-12-29: **The landing page is an app of its own, `apps/landing`, built from the owner's astro-ignite starter**: replaces "The console's address opens on a landing page for someone signed out" (2026-12-28). It is a static Astro site at its own address (`VITE_LANDING_URL`), with the same sections, copy and screenshots, and no JavaScript to download. In the console, `/` signed out opens the sign-in form again, and `/about` leads to the landing page. The legal pages stay in the console, where the sign-in form links to them.
- 2026-12-29: **The landing page is served at `oppenheimer.build`, and the console stays at `dev.oppenheimer.build`** (follows from the line above): the owner named the address. The dev server runs it as one more container behind the same tunnel, off until `LANDING_HOSTNAME` is set, and no deploy waits for it (`deploy/dev/README.md`, "The landing page").
- 2026-12-29: **A session opens on Chat again**, as from 2026-11-02 to 2026-11-04: the owner wants to use the chat daily, to improve it. What sent it back to Terminal then, waiting for the whole transcript at each move between sessions, is gone: the host sends the last turns first, and a tab keeps the chats of the sessions it read last. The terminal shows until the host sends the chat and stays for an agent that has none. While the agent waits on something the chat cannot show (a plan to approve, a sign-in, the dialog of an agent it does not read), a card in the composer's place says so and opens the terminal, so no typed message lands in a dialog nobody read. A finished run's button reads Open session, not Open in terminal. A share, and the phone app, still open on Terminal.
- 2026-12-29: **A bot is one of eight plush characters, and the large one moves** (`packages/mascots`): replaces the drawn hatted face with its picked hat, eyes and mouth. The owner wanted mascots "like short videos", with the scientists' lore, and chose plush. Each avatar colour is one character (Meitner, Oppie, Albert, Bohr, Curie, Noether, Feynman, Wu), so nothing stored changes and a bot already there becomes the one its colour is; a face picked before is no longer shown. A new bot named after one starts as it. Lists show the face, still; from 56px the character moves, in its chat with what the bot is doing (idle, working, needs you, asleep while its host is offline, waking), and under reduced motion its still. The package holds the clips and the Blender scripts and has no React; the component is in the design system. The console loads the small clips only; a large quality is rendered for pages that show one big.
- 2026-12-29: **Chat stands first in a session's view switch, and nothing moves between the two views** (asked by the owner after a first day on Chat). A session whose agent has a chat opens straight on it: the pane holds the chat's place and the switch's from the start, where it drew the terminal until the host sent the chat; a host that sends none within 5 seconds (an old runner) gives the pane to the terminal. Going to the terminal and back hides the chat rather than closing it, so its place, its open folds and an unsent message are where they were.
- 2026-12-29: **A new session is one chat from Send to the agent's first words** (asked by the owner: the loading was "not well synchronized"). It went through the steps of the start, "Loading conversation", "Nothing said yet" and then the conversation, each swapped for the next within a second and a half. The chat now opens on what was sent, with one line under it that says what the start is doing, and the agent's first turn takes that same place. The list of steps stays for the Terminal view, an agent with no chat, a session its host starts in the cloud and a start that failed.
- 2026-12-29: **A Claude Code chat opens with Claude Code's mascot** (asked by the owner, who missed it in Chat): the character its terminal prints when it starts stands over the first message, and in a chat with no message yet, taken from the CLI's own glyphs. Over the first message it has beside it what the terminal prints there: Claude Code and its version, the model it first answered on, and the folder, which the runner now sends off the transcript (a host still on an older one shows the name and the model); the plan is not in it, so it is left out. It scrolls away with the conversation and is not drawn while there are earlier turns to load. Other agents have none, and a shared session, whose guest is not told the agent, shows none.
- 2026-12-29: **The characters move in the sidebar too** (asked by the owner on the first look): replaces "Lists show the face, still" in the line above on the plush characters. A bot's row plays the face alone, on a clip of its own (64px, under 10 KB, about 65 KB for all eight idling), doing what the character beside the chat does. Idle or asleep it moves once and rests 6 to 16 seconds, so a list takes turns and stays cheap to draw; working or asking for you, it keeps on. Tabs, menus and the faces of a folded list stay still, and so does every face under reduced motion.
- 2026-12-30: **A stopped session on its way back shows one thing: the skeleton of its conversation** (asked by the owner: "just one state for this no? Just the skeleton"). Restart kept the stopped page with a busy button, then came "Loading conversation" with its icon and a sentence, then the conversation. The stopped page now goes the moment Restart is pressed, or is not drawn at all when opening the session restarts it, and the skeleton stands alone until the conversation is there; on Terminal, and for an agent with no chat, it is the ghost of a few lines, until the terminal prints again. A conversation this tab still holds is drawn at once, and a message sent before the terminal is back stays in its field. A restart that fails, or that the host does not answer, goes back to the stopped page with the reason. Any other wait for a conversation reads the same.
- 2026-12-30: **The characters' clips are served from Cloudflare R2, not from git** (asked by the owner, to keep videos out of the repository; chosen for all of them, the console's small ones too). They are in the public bucket `oppenheimer-videos`, at `videos.oppenheimer.build/mascots/`, each under a name that carries its hash, so a browser keeps it for a year. The pictures stay in `packages/mascots`: what shows while a clip loads, and in its place where the bucket cannot be reached. A self-hosted console plays them from the same address.
- 2026-12-30: **The desktop app is released the way the runner is** (`apps/desktop/README.md`, "Release"): the owner asked to release it and manage it like the runners. A `desktop-v*` tag builds it for Macs and 64-bit Linux, the runner's offline key signs its manifest, and the dev server serves it on a beta and a stable channel. An installed app takes only an update that key signed, where electron-updater alone would trust whatever the server says. A beta also follows stable. Unlike the runner it does not go back to an older version by itself. No Windows release: there is no certificate to sign one with.
- 2026-12-30: **A session's chat names its images, and its host sends one when it is drawn** (issue 1725): replaces the preview each entry carried since 2026-12-28 for Claude Code, from a runner and a console that can (`attachment.chat.image`). Making and sending a preview of every screenshot was most of what a scroll up waited for, for pictures nobody opened. A call's images are now inside the call, for every agent, so a folded turn no longer shows them; an image pasted with a prompt stays on the message.
- 2026-12-30: **A session's chat asks for its earlier turns ahead of the reader, and a tab keeps the last 20 chats with the reader's place** (issue 1725): replaces the page asked for, after a short wait, once the reader was at the top, and the five chats kept. A Claude Code chat's lines carry no pictures now, which was most of what one weighed. The place is the turn on top of the pane; it is not kept across a reload.
- 2026-12-30: **Every agent's chat goes tail first, as a hard rule** (issue 1725): an attach sends the last turns and the console asks for older ones as the reader nears them. Claude Code's and Qwen's do. Antigravity, Codex, Grok, OpenCode, Hermes and ZCode still send every turn on every attach, and are made to one at a time; a runner test lists them, and a new agent's chat cannot join the list.
- 2026-12-30: **Every agent's chat goes tail first now, with no exceptions** (issue 1725; follows from the line above): Antigravity, Codex, Grok, OpenCode, Hermes and ZCode do too, so the list the runner test kept is gone. The phone asks for a chat's earlier turns as the reader nears the top, as the console does; the find in a chat looks through the turns loaded so far. A tail is still read from at most 4 MB of a transcript, so a chat whose host wrote more than that while the reader was away comes back at its end, not at their place.
- 2026-12-30: **A message never answers what the agent asks** (from trying each agent's real CLI, where a message's Enter allowed a command nobody had read): the console reads the question off the agent's screen and holds the message, saying it goes after the answer. For the same reason of one message arriving as written, a message to Claude Code or Grok first empties the agent's prompt, as Qwen Code's and ZCode's already did, so a draft left unsent in the terminal is lost, whoever sends (the chat, a bot, `opp`, the runner); in Claude Code an answer or a dismissal loses it too, since its question stays closed until the prompt is empty. A message a guest writes in a shared session's chat is held too, but empties nothing. The phone app does not read the screen and holds nothing yet.
- 2026-12-30: **A bot's chat has no bar: the bot's face stands centred over the messages and opens everything about it** (asked by the owner, after Meta's Muse, and approved on a clickable design): replaces the page bar with a small face and name, the activity panel's button beside the wrench and the "…" menu. The messages scroll under the face, the wrench keeps the right corner, and the menu is in the panel, whose face and tabs now stay while its list scrolls. Among Sessions' tabs the bar of tabs stays and the face stands under it. In a window too narrow for the panel beside the chat, a bot opens on its chat, and the panel is shown once asked for. This is the first of seven steps; files, permissions, profile and connections move into the panel next.
- 2026-12-30: **The person's own messages are pastel blue in the console, in bots' chats and sessions'** (asked by the owner: "I want my responses to have a pastel blue"): replaces the grey they shared with code blocks. The phone app keeps the grey until it is asked for there.
- 2026-12-31: **A bot's chat names the session each time the two exchange something** (asked by the owner: "Every time there is communication between sessions I should see the thread like projects"): the session's name and state stand over what the bot says after it starts a session, points at one, writes to one, answers one or hears from one, whether the tool calls are shown or not. Until now only a session it started, showed or was woken by had the line, and only with the tool calls hidden. Not yet: cloud sessions started several at once (named only when the bot tells what one reported), the phone, and the session's own chat, which does not say a bot wrote to it. In the console a tool's line names the session it was given instead of its id, and with the tool calls hidden an approved start no longer has a line of its own beside the session's.
- 2026-12-31: **A person's own host being offline or slow is not an error in Sentry** (asked by the daily Sentry run, answered by the owner): the API still answers and logs it as before, and stops reporting it, since nobody here can act on it. A host that answers with a failure is still reported, which may be the runner's bug.
- 2026-12-30: **A bot's files are edited beside its chat** (the second of the seven steps approved on the owner's clickable design): the panel's Memory and Skills tabs become one Files tab, where `SOUL.md` and `INSTRUCTIONS.md` open in an editor that shows the text formatted, with its earlier revisions. The editor is CodeMirror, which keeps the file's markdown letter for letter and only hides its signs, so a save changes nothing the person did not touch; a rich-text editor would rewrite the whole file on each save. It loads when a file is first opened. `MEMORY.md` and the skills still open on their settings pages until their own steps, and until then the panel says how many facts the bot remembers, not which. The soul and the memory stand there as the two colour covers of Profile, in a red and an indigo after Muse's (the owner: "The memory has to be like muse more beautiful"); the instructions are a row under them.
- 2026-12-31: **An IP address leaves a host's timeline 90 days after the host was last seen on it** (changes the 2026-09-26 line that moved host metadata off the `host` row, which kept the addresses in `host_event` for its 180 days while `host_network` lost them at 90): the same `RETENTION_HOST_NETWORK_DAYS` now rules both. The entry stays until 180 days with what else it says of the move, the place and the network operator.
- 2026-12-31: **A home host that blocks a bot's shell is a failure of its own, `host_blocked`** (asked by the daily Sentry run, answered by the owner): the chat says why the turn never started and links to the bot's Home host page, where the bot can be moved to Oppenheimer, instead of offering to send it again. A goal pauses for the person and a loop stops. It is no longer reported to Sentry, since the switch is the host owner's. A host that is offline, has an old runner or has no Claude Code stays a failure with no kind for now.
- 2026-12-31: **A bot's memory is edited as a document, `MEMORY.md`, and stays separate facts underneath** (the third of the seven steps; the owner: "The memory has to be like muse more beautiful"): it opens beside the chat from its cover, a fact a line under "Always in mind" and "Noted along the way", with who wrote each and when. A real file would lose that, and a bot that learns while the person types would write over them, so a save sends only the lines the person touched, all or nothing, each with the version it was read at. If the bot changed or tidied away one of the same facts meanwhile, the save is refused, the lines say what the bot wrote, and the person picks whose words stay. Lines read newest first: where a new line was typed is kept with the unsaved changes, and after a save only until the file is closed. A fact another of the person's bots shared is read there and changed on that bot. The Memory settings page stays until step six.
- 2026-12-31: **A line of a bot's memory stays where the person put it** (the owner's "Go" on storing each line's place; replaces "newest first" and "only until the file is closed" in the line on `MEMORY.md` above): each fact stores its position, a save says which line a new or moved one stands under, and the console reads the facts in that order. What the bot learns goes on top, a line that is only reworded does not move, and a tidy-up leaves the lines it did not rewrite in place. The order a bot is shown its facts in, and the one `GET /bots/{id}/memory` answers, stay newest first.
- 2026-12-31: **A bot's skill is a file, its name and what it is for on top** (the fourth of the seven steps): each skill in use is a row of the panel's Files tab and opens beside the chat as one text, a title, a sentence under it, then the steps, and "New skill" opens the same file with the parts to write over. It is still stored as a name, a description and a body, read out of the text on a save, so nothing changes for the bot. Who may run it, keeping it out of a tidy-up, archiving and deleting are in the file's menu, since they are not part of the text. A skill counts its revisions so that a save over one the bot wrote meanwhile is refused and the person's words stay; the earlier texts are not kept, unlike those of `SOUL.md` and `INSTRUCTIONS.md`. The Skills settings page stays for archived and built-in skills until step six.
- 2026-12-31: **An approved call that did not do its work says "It failed", and why** (the owner, on what the line of 2026-12-30 left: "Do it all no"): the line that reports a call run after a yes said "Done" when its host refused it, never answered or its command ended with an error. The approval ends `failed` for all of them, and for one a system's rate limit stopped, and keeps the session it may have reached. The bot still reads "It ran", since some of those may have gone through. With it, the rest of the bots' chat takes the looks already chosen: whatever woke a bot is one quiet line on the left in place of a centred divider, a notice and a card; its form takes the question card's look; and so do the Inbox's cards, where an approval's and a permission's answers are numbered rows. The phone app draws an event by its stored words and still says "it finished".
- 2026-12-31: **Why a bot's call did not do its work is said in the console's language** (the owner: "Do it all no"): the reason under a step, and under the line that reports an approved call was English whatever the language. The API now stores the reason as a code with what it names (a host, an exit code, when a limit lifts) beside its English words, and the console says the code itself. An error of ours is said by its catalog code, as anywhere else in the console, except where those words would mislead in a chat (something that changed meanwhile, was not found or not valid, a host gone offline, a send nobody confirmed), and the chat's export says why a call failed too. Why a card asks and why a subagent stopped are said the same way. In their own words, still: a host's or a provider's error, a subagent's engine's, the sentence Auto's reviewer writes on a card, a tool's refusal of what the bot asked (written for the bot, in English), what the engine answers a call it cannot read or a tool that does not exist, and the lines stored before. An approved call a limit stopped now says until when.
- 2027-01-01: **In a bot's chat, what can be done with a message floats over its corner** (asked by the owner, after Claude's project chat: "the button to copy a chat in the bots view has to be a tooltip"): pointing at a message, or tapping it on a phone, shows a small bar with its time, a reaction and copy. It replaces the row under each message, which kept its height empty, and the one copy of the whole answer: each thing the bot said has its own bar, and Copy takes that message. Retry is on the bot's last words, or on the line under the turn where there is one. A session's chat keeps its row for now.
- 2027-01-01: **The desktop app signs in with Google and GitHub through the system browser** (issue 1825): replaces the dialog that said to use email and password. The browser signs in on a page of the console and hands the app a code over `127.0.0.1`, not a URL scheme, which a Linux AppImage cannot be relied on to register. The code lives a minute, works once and only with a secret the app kept. The page waits for a press of Google or GitHub even in a browser already signed in, so no program on the computer gets a sign-in by opening a link. The app's session is its own: signing out of the browser later leaves it.
- 2027-01-02: **A bot's permissions and scheduled tasks are changed in the panel beside its chat** (the fifth of the seven steps): the Permissions tab holds the approval level, one Allow, Ask or Off for each group of tools with its tools folded under it, the rules and the standing yeses; the Activity tab lists every scheduled task, each with Run now, Pause, Edit and Delete. A group's choice is the API's to work out and is stored as its tools' own settings, so a tool can still be set apart, and then none of the three is lit: **Ask** covers what reaches outside (every tool where nothing does but what is decided call by call), and has what only reads ask, not run, where the owner had it off, **Allow** covers it all but what is decided call by call, which asks where the owner had it on Ask or Off, and **Off** covers every tool. A new task, and when one runs, are still asked for in the chat: the panel starts the message under whatever was typed. The panel calls them scheduled tasks, as the design does; the settings pages keep "routines" until they go in step six.
- 2027-01-02: **An ask on GitHub is the owner's by their GitHub account, not by its login** (`apps/api/src/bots-chat/modules/work/domain/github/bot-github-ask.policy.ts`; from the review of the whole code): replaces matching the login, which an account can give up. The account is the one the owner connected, or without one that of their oldest GitHub token, by GitHub's user id, and with either id unknown nobody asks. An owner known only through an App installed on their personal account, with no connected account and no token, connects GitHub again, on a deployment that has `GITHUB_USER_TOKEN_KEY` (without the key no account is kept): an installation is stored with no account id.
