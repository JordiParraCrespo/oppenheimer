# 0.6 — MCP, CLI and agent

**Goal:** Oppenheimer driven by programs, not only by the console: an
MCP server so any agent can use it, a CLI for people and scripts, and an
agent of our own on top.

## What exists to build on

- API tokens and OAuth for MCP clients, governed by the scope catalog
  (`packages/shared/src/scopes/`, `.agents/rules/scopes-and-credentials.md`).
- The generated typed API client (`packages/frontend/api-client`).
- `../../archive/vision-and-plan.md` §3's delegation primitives (`spawn_task`, `wait_task`,
  `send_message`) exposed through MCP, with the coordinator "just an
  agent with that MCP server enabled".
- The runner already is a CLI on the host (`runner sessions`, …); the
  starter's own CLI and MCP apps were pruned. They came back on 2026-11-02
  from the Flama boilerplate's `cli` and `mcp` plugins
  (`flama-ai-plugins`), rewritten for Oppenheimer (below).
- Host-side delegation exists (2026-11-02, from herdr-core): an agent in a
  session starts child sessions, types into them, waits for them and hears
  their reports through `runner sessions run|send|wait|report|children`
  (`runner --skill`). What 0.6 adds is the control-plane half: children the
  console lists, and the same verbs over MCP to agents on other hosts.

## Questions to answer first

1. Is "Agent" the delegation coordinator of `../../archive/vision-and-plan.md`, an agent that runs
   unattended (the Agent SDK add-on `../../archive/terminal-first.md` keeps for later), or both?
2. Does the MCP server live in the API process (Better Auth's `mcp`
   plugin already serves OAuth) or as its own app?
3. One CLI for users, separate from `runner`, or `runner` grows user
   commands?
4. Which scopes does each surface need, and do new ones enter the
   catalog?

## What is built (2026-11-02)

The CLI and the MCP server, both thin clients of the API over HTTP, on the
same scoped API tokens, built from the Flama boilerplate's `cli` and `mcp`
plugins:

- **`opp` (`apps/cli`)**, for people, scripts and agents in sessions:
  `hosts`, `projects`, `sessions list|get|run|send|wait|stop|close`,
  `automations list|create|run|pause|resume|delete`, `bots list|chat`,
  `tasks list|add|move`, `tokens`, `mcp install|status`. Names (a host, a
  project, `owner/name`, a bot) resolve to ids or are refused when ambiguous.
  `wait` and `bots chat` poll the API until the work settles.
- **The MCP server (`apps/mcp`)**, stdio and Streamable HTTP: the same
  verbs as tools, offered only when the credential's effective scopes cover
  them, with instructions that tell an agent how to hand work to another
  host (`list_hosts` → `start_session` → `wait_for_session` →
  `send_to_session`).
- **`POST /v1/sessions/{id}/prompt`**, the one endpoint the API lacked: the
  bots' `send_to_session` command, now reachable by a person's credential,
  recorded in the log as `{ kind: 'person', userId }`.
- **The proof** is `e2e/tests/fleet/opp-cli.spec.ts`: an agent in a session on
  one real host runs `opp sessions run --host <other>`, and `opp` then
  prompts, waits on and closes the session on the other host.

## Answers so far

2. **The MCP server is its own app** (`apps/mcp`), not the API process: it
   is a client of the API like any other, built per request from the
   caller's credential, so it can run beside a desktop client (stdio) or as
   one hosted server (HTTP). The API keeps what is the API's: Better Auth's
   `mcp()` plugin, the OAuth provider remote clients sign in through.
3. **One CLI for users, separate from `runner`.** The CLI reaches
   automations, bots and tasks, which are workspace resources, not things on
   a host; carrying each over the runner's link would have copied the API
   into the link protocol. The runner stays the host agent, and `runner
   sessions run|send|wait` stays the same-host fast path with no credential.
4. **No new scopes.** Every tool and command needs the scope its endpoint's
   `@RequireScopes` already names (`apps/cli/README.md` has the table). A
   token acts inside a workspace only when it is pinned to exactly one
   organization, so `opp login` and `opp tokens create` pin the token to the
   caller's workspace.

## Still open

- **A credential inside a session without pasting a token.** An agent on a
  host runs `opp` today with a token it was given. The plan is the GitHub
  token's shape: the control plane mints a short-lived token scoped to the
  session over the link (`credentials.token` already exists for GitHub), the
  runner hands it to `opp` on that host, and it is revoked when the session
  ends.
- **`opp` on every host.** It is not installed with the runner yet. Either it
  ships in the runner's signed release, or `runner --skill` names how to get
  it; the second is cheaper, the first works offline.
- **OAuth grants carry no workspace.** An MCP client signed in through the
  consent screen is answered by workspace routes as an unpinned token is
  (refused), because `credential-scope.resolver.ts` gives grants no
  organization. With personal workspaces, the grant's tenant can be the
  owner's one organization; it is an auth-kernel change, so it waits for its
  own review. Until then, a hosted MCP server works with pinned API tokens.
- **Children the console lists** (built 2026-12-17). `runner sessions run`
  from a session the control plane made asks it for the child on the link:
  `session.spawn` → `session.spawned`, or a `command.failed` with the ask's
  id. The control plane makes the child through the same create a person's
  session takes, as the parent's owner, in its project and on its host,
  with `work_session.parentSessionId` set and the host's handling of the
  child (`outliveParent`, `quiet`, `keep`) kept beside it, so every launch,
  a restart's and a hello's included, carries `session.create.child`. The
  child takes the parent's permission level, and its model and effort when
  it runs the same agent. It runs in a worktree of its own of one of the
  parent's checkouts (its installation, so a host cannot name another
  repository); see "A child's own worktree" below. Refused: a parent that is not
  running on the asking host, a tree deeper than three
  (`SESSION_CHILD_MAX_DEPTH`, `SESSIONS_065`), a ninth running child
  (`SESSION_CHILD_MAX_RUNNING`, `SESSIONS_066`); the agent reads the
  refusal as `SESS_026`. A spawn that is never sent, or a parent the
  control plane never made, is made on the host alone, as before; one that
  is not answered in 20 s is reported, not made again here, since the
  control plane may have made it. The sidebar draws a child under its
  parent, 16 px in per level, and the parent folds it away with a chevron
  over its glyph; a folded parent wears the amber dot while a child waits
  on the reader. A child whose parent is not in the list is drawn at the
  top. Not yet: the delete dialog saying a parent takes its children
  with it; and children over MCP, for agents on other hosts. A session
  `opp` starts is still an ordinary session, with no parent.
- **A child's own worktree** (built 2026-12-17). By default a child of a
  session with one checkout gets a worktree of its own of that repository,
  on a branch of its own, cut from the commit the parent's HEAD is at
  (`git rev-parse HEAD` in the parent's worktree): two agents in one tree
  wrote over each other's files, and a child cut from `origin/<base>` had
  none of the parent's unpushed commits. The parent's worktree and the
  child's share the host's store, so the commit needs no push. The ask
  carries it as `session.spawn.startCommit`; the control plane keeps it on
  the checkout (`session_checkout.startCommit`, a full object id, checked)
  and sends it on `session.create`'s checkout, so a create sent again cuts
  from the same commit. `baseBranch` stays the parent's, which is what the
  child's changes are read against. What the parent has not committed stays
  the parent's: the skill tells the agent to commit first. `--here` shares
  the parent's folder as before; `--base` cuts from that branch on origin;
  `--repo` names another of the parent's repositories, cut from its base. A
  parent in a plain folder, or over several repositories with no `--repo`,
  has no one tree to cut from and shares its folder. A parent whose HEAD
  cannot be read refuses the child with that way out, rather than cutting
  it from the base unasked.
- **Question 1** (what "Agent" is) is unanswered.

## Decision log

- 2026-11-02: the CLI and the MCP server are separate apps over the API
  (questions 2 and 3), ported from the Flama boilerplate's plugins; no new
  scopes (question 4). A follow-up prompt over HTTP is
  `POST /sessions/{id}/prompt`, logged as sent by the person.
