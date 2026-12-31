---
name: add-coding-agent
description: Add a coding-agent CLI (a new agent a session can run, like Claude Code, Codex, OpenCode, Grok, Pi, Oh My Pi, Antigravity, fx, ZCode, Hermes or Muse) to Oppenheimer the way this codebase does it — its flags read off the CLI's own source, one catalog entry, the runner's launch, probe, install and screen manifest, the console's mark and picker, the chat view, the docs — and prove it live with the real CLI on a real runner. Use it whenever the user asks to add, integrate, support or try a coding agent or agent CLI in sessions ("add Gemini CLI", "can we run Amp", "integrate X's agent", "make Y a session agent", "give Z a chat view"), or to fix how an existing agent launches, resumes, is typed into or reads in the chat, even if they never say "catalog".
---

# Add a coding agent

A coding agent is a CLI the runner starts in a session's tmux window 0. Almost
everything about it is **data in one catalog entry**
(`packages/shared/src/agents/`), which the console reads directly and the
runner reads through generated Go tables. The code is the agent's folder in the
runner (its screen manifest, an optional chat reader), and the places that list
agents by name.

This file is the process. The why behind each rule, with the commit that
learnt it, is `references/lessons.md`, filed by step: read a step's section
there when the step raises a question, and add what this integration learns
to it. Its table names the agent whose commit is the closest shape to copy.

Lane: a new agent is new behaviour, so `/propose` (`/cook` picks it). The
steps run in the order `steward` writes down.

## 1. Read the CLI, not its docs

Install or build the real CLI and read its **argument parser and TUI source**
(or `--help` and the guide it installs when there is no source). Write down,
with the version:

- **The binary**, and how a person installs it: a release with checksums, an
  npm or Bun package, or nothing.
- **Model**: the flag, the ids, the default. No `--model` means no models, unless the CLI starts from a model saved in its own settings (`launch.modelFile`).
- **Permission**: the values for Ask, Auto and Full access. Ask is sent even
  when the CLI's default is permissive; no approvals means no `permission`.
- **Effort**: the flag and the levels each model takes.
- **First task** in an interactive session: a trailing positional, a flag, or
  none (a positional that is a subcommand, or one that runs headless, counts
  as none). Never the headless `-p`. Try a task that starts with `-`: a parser
  that reads it as a flag needs the `--flag=<task>` form.
- **Resume**: how a stopped session reopens its conversation, and **what it
  does when there is nothing to reopen yet** (a restart before the first
  message): run it. A by-id flag the runner learns goes in the existing
  `conversation.reopen`, not a new field.
- **Login**: the host of the URL the person is shown (not the API's base),
  and the variable that moves the login.
- **Where it keeps the conversation**: a file per session, a local API, a
  database (step 5).
- **Its screen**: the strings it draws mid-turn, at an approval, at a
  question, at sign-in, and idle, **seen in tmux**, not only read in the
  bundle. With no key yet, point the CLI at a fake OpenAI-compatible server
  on loopback that scripts a tool call, and watch every state.
- **Its keys**: submit, interrupt, empty the prompt (step 3).
- **Whether its work outlives its terminal** (a client of its own server or
  gateway).
- **Its updater, run on the install the runner makes**: one that prints
  instructions and exits 0 is no updater; one that updates itself at launch
  may write somewhere else.
- **What turns its transcript off** (a setting that disables recording takes
  the chat and resume with it).

## 2. The catalog entry

In a module of its own beside `catalog.ts` (`hermes.ts`, `muse.ts`), composed
into `CODING_AGENTS`. The doc comments on `CodingAgentDefinition` and
`CodingAgentLaunch` are the contract.

- The id in `CODING_AGENT_IDS` (before `shell`). Comment each field with where
  its value was read, and the version.
- `models`: a model another agent lists keeps that agent's label. A gateway
  id may pin its provider in `launch.model`. Levels several agents share go
  in `effort-levels.ts`.
- `launch.permission` / `effort` / `prompt` / `conversation` as read, with a
  `launch_test.go` case for a task that starts with `-`. No first
  task means no `prompt`. New session, bots, `sessions run`, Plan's Start
  session (`agentTakesTask` in `packages/shared/src/agents/catalog.ts`)
  and automations (`automation-agent.policy.ts`, `automation-draft.ts`) derive
  from it; add the agent to their comments. `taskIsNote` is the blank
  terminal's alone.
- `input`: `TYPED_INPUT`; `clear` when the prompt can hold text nobody left
  (step 3); `quit` when the work outlives the terminal (the lines that end
  it, each then `submit`).
- `transcriptLocation`, `configDirEnv`, `loginTargets` when they apply.
- Install and update in `host-setup.ts`, never the catalog: a checksummed
  release (`release-install.ts`) or a registry package
  (`install-scripts.ts`), never a script piped into a shell. `update` only
  for an updater seen working on that install. A failed install
  removes what it put on `PATH`. No terminal release: no `install`, and the
  catalog spec's install test names the agent and why.
- A field the catalog lacks is three edits: `definition.ts`, its line in
  `scripts/emit-agent-catalog.cjs` (emitted only for agents that set it), and
  the Go that reads it (`internal/sessions/domain/input.go` or `launch_args.go`),
  with a runner test.
- `pnpm --filter @oppenheimer/shared generate` writes `launch_catalog.gen.go`,
  `host_tools.gen.go`, `agent_update.gen.go` and the protocol schema. The new
  enum value is a compatible change: an old runner sends no entry for the
  command, which the API refuses (`SESSIONS_011`).

## 3. Typing into it

Three senders: the console's chat (`SessionChat.send`), the API's
`promptTyping` (bots, wakes, `opp prompt`) and the runner's `Children.Tell`.
They read `input` from the catalog: TypeScript through `clearOf(agent)`, the
runner through `Agent.Input()`. Never put an agent's keys or timing in one of
them.

- Find the key that empties the prompt (not one that counts towards quitting)
  and whether **anything puts text there the person did not**. If so,
  `input.clear: { keys, settleMs }`, with `settleMs` the time the TUI takes to
  act on it.
- Prove it live: put text in the agent's prompt the way it does, send from the
  chat and through `POST /sessions/{id}/prompt`, and read what the agent
  stored.

## 4. The runner

- `internal/sessions/domain/session.go`: the `Agent` constant, its
  `agentCatalogIDs` row, the comment listing agents.
- `internal/host/domain/facts.go`: the `Tool` constant and `ProbedTools`.
  `internal/arch` counts the agents named outside their folders
  (`agentNamesLeft` in `agents_test.go`): this constant, when the binary's
  name is the runner's `Agent` value, and the line in `agentHomes.Files` below
  each raise their file's count by one. No other count goes up.
- The runner's help lists the agents from the catalog; nothing to write there.
- **The agent's folder**, `internal/sessions/adapters/agents/<agent>/`, named
  by the runner's `Agent` value (`claude` for `claude-code`); the package's
  `doc.go` lists what goes in one. No other code in the adapters
  names the agent, except a line in the `agents.go` of each adapter it uses.
- **The manifest**, the folder's `screen.json`, with a line in
  `manifest/agents.go`. Save a screen captured from the real CLI for each state
  it has rules for, in `testdata/screens/` (`<state>-<what>.txt`, and a
  `.title` when the pane had one). Never type one by hand. Each
  rule from the CLI's source or seen live, with a `note` saying where and on
  which version; `notes` says what is not yet watched. The working rule is
  anchored to the status line and lists every word it takes; the idle prompt
  has a rule; patterns are checked against `tmux capture-pane -p`.
- **Folder trust.** A session's folder is one the runner made for the agent,
  so the agent never asks whether to trust it. If the CLI has such a question
  (search its source for "trust"), the runner answers it before launch: the
  agent's folder has a `trust.go` (a `trust.Truster` from
  `agenttrust/trust`, with a line in `agenttrust/agents.go`) that writes the
  answer where the CLI keeps it (Claude Code's `.claude.json`, Codex's
  `config.toml`, agy's `settings.json`), its path wired as in section 5, every
  other key the person's, a file that does not parse left alone. Prefer that
  over a per-launch flag, which a resume or a restart can lose. One with no
  such question says so in the manifest's `notes`.
- **The model**, when the command line takes none: a `setting.Setter` in the
  agent's folder, with a line in `agentmodel/agents.go` (`agents/zcode/model.go`)
  and its path wired as in section 5, into the `agentmodel.Options` of
  `internal/sessions/module.go`.
- Tests: `TestBundledManifestsLoad`'s list; for folder trust, a test in the
  agent's folder that the folder is trusted and the file kept; a
  `launch_test.go` case for argv
  (what it does not take adds nothing, Ask is sent, a restart resumes right);
  if the runner installs it, `TestInstallScriptsByKindAndPlatform` and
  `TestOnlyUnattendedAgentUpdatersAreRun` (`false` for one that updates
  itself).
- If the runner installs it: `KNOWN_AGENTS` and the usage line in
  `scripts/runner/install.sh`, with an alias when the id is not the binary's
  name; the Add host prompt in
  `apps/api/src/hosts/infrastructure/runner-release.config.ts`; the runner
  README's `runner agents install` row.

## 5. The chat view

The runner turns the agent's conversation into the transcript lines the
console already draws (`chat.Entry`, in `transcript/chat`). What the console
reads off the agent's screen instead (its spinner, whether it rests, asks or
failed, its permission dialog) is in `packages/frontend/consumer`, under
`sessions/chat`, by agent, from the real CLI's captured screens. The reader is `conversation.go` in the agent's folder, and
implements the interfaces of `transcript/chat` the agent supports.

| The agent keeps | Read it with | Example, under `agents/` |
| --- | --- | --- |
| a file per conversation | a `chat.Source` (finder + transcriber) | `codex`, `grok`, `qwen` |
| a local API | a `parts.Store` over the API | `opencode/api.go` |
| a database in OpenCode's shapes | a `parts.Store` over the file | `zcode` |
| a database of its own | a `chat.Follower`, and `chat.Pager` when it can page | `hermes` |

- **What only its screen says**: an entry in `SCREENS` (`agent-screens.ts` in
  the consumer's `sessions/chat`), which does not compile without one: what it
  draws while it works, whether a stop or a failure leaves a turn open in its
  transcript or its stop key quits it at its prompt, and how it says that the next key answers a question.
- **Wire it in**: an `Options` field and a line in `transcript/agents.go`; a
  field for the path in `AgentFiles` (`internal/sessions/agents.go`), copied
  into the adapter's `Options` in `agentReaders.over` there; its value in
  `systemAgentFiles` (in `internal/cli`, with `agentHomeFile`, honouring the
  agent's home variable). An agent with a home variable also gets a line in
  `agentHomes.Files` (`internal/cli/agent_homes.go`), or an account with its
  own homes reads the system's.
- **Only this session's conversation**: in its directory, since it launched,
  never a neighbour's or an internal thread the CLI writes beside it.
- **Hidden rows out, before any window or limit.**
- **Read-only**: a database opened `mode=ro`, a missing one is "nothing said
  yet", columns read by name, no SQL built from text (a list is one JSON
  parameter with `json_each`), every `Close` checked, compaction copies folded
  as the agent folds them. `modernc.org/sqlite` is confined to
  the folders that need it: a new one needs its name in the `confined` row in
  `internal/arch` and in `ARCHITECTURE.md`.
- **Secrets off argv**: in the session's tmux environment.
- **Tested on a conversation a real session wrote**, with a tool call, saved in
  `testdata` beside the chat it reads as (`chat.jsonl`, checked by
  `chattest.Saved`, rewritten with `go test <package> -update`).
  Take tokens and personal paths out before saving. Say in the
  reader when the store's shape is undocumented.
- The chat goes tail first, from its first version: an attach sends the last
  turns and the console asks for older ones (`chat.TurnCutter` for a file per
  conversation, `chat.Follower` with `Outbox.KeepEarlier` for any other).
  `transcript/agents_test.go` refuses an agent that has neither. Call
  `chattest.TailFirst` in the agent's own test: it alone checks that a
  `chat.Follower` sends its tail, and any agent's pages against its whole chat.
- `CHAT_AGENT_IDS` in `packages/shared/src/agents/chat-agents.ts` names the agent,
  so its session opens on the chat with no terminal drawn first.
- The guide's Sessions page names the agents with a chat, and the runner README
  those of them that `transcript.read` refuses (`SESS_018`).

## 6. The console and the docs

- `agent-mark.tsx` (design system): the mark from the agent's published brand
  asset, its line in the doc comment, its source in
  `packages/frontend/design-system/AGENTS.md`. With none, the bot glyph.
- `apps/web/src/sessions/lib/agent-choices.ts`: off in New session
  until switched on in Settings → Agents; name it above `OFFERED_BY_DEFAULT`.
- `pnpm generate:api-client`.
- The guide (`apps/docs/docs/guide/`): `overview.md`, `faq.md`, `sessions.md`,
  `hosts.md`; then `pnpm generate:guide`.
- A changeset naming every package touched.
- Light and dark screenshots of `/settings/agents` and New session with the
  agent picked (`local-stack`, "Show a visual change").

## 7. Prove it live

Unit tests and a stand-in prove the wiring; only the real CLI proves the
flags, the screen and the chat.

1. **The real CLI**, built or installed where every account can read it
   (`/opt/<agent>`), behind a wrapper with this sandbox's proxy and CA
   (`HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS` or the CLI's own variables). Refresh
   the proxy port before each run. A downloaded project's install scripts need
   the user's go-ahead.
2. **Its key** through `request_credential` for the model API's host, never
   from chat; the CLI's config gets a placeholder the proxy replaces. One
   headless call checks it.
3. **A real runner**: with `node scripts/stack/stack.mjs up --web`, a
   throwaway spec run by
   `cd e2e && E2E_FLEET=1 FLEET_HOSTS=local npx playwright test --project=fleet <spec> --reporter=list --trace off`.
   In it: `pairedHosts`; as the host user, the wrapper on `~/bin` and the
   CLI's config in its home; `killRunner()`; poll `GET /hosts` until the
   tools list the binary; `createSession(api, hostId, installationId, { agent, launch: { permission } })`.
4. **Drive it like a person**: type into `.xterm`, read `.xterm-rows`, switch
   to Chat ("How to read this session"), send from the composer, and read what
   the agent stored as the host user. Cover an approval, a stop mid-turn, a
   restart, and a message after text was left in the prompt.
5. Delete the throwaway spec; the screenshots go to the user and the PR.

What stays committed is a **stand-in**: `e2e/fleet/<binary>` drawing the
agent's screen and writing its conversation as the real one does, its `COPY`
in `e2e/fleet/Dockerfile`, its name in `SHIMS` (`e2e/support/fleet-local.ts`),
and a fleet spec for what it adds (`hermes-chat.spec.ts`, `agents.spec.ts`).
The fresh verifier gets this recipe in its brief.

## 8. Before the pull request

- `pnpm --filter @oppenheimer/shared check:generated`; the runner's
  `go test ./internal/sessions/... ./internal/host/... ./internal/cli/... ./internal/arch/...`;
  the shared `src/agents` specs; `pnpm ci:local`.
- Another agent landing meanwhile conflicts in every list above: merge `main`,
  keep both sides, rebuild the generated files, and read `agent-mark.tsx`
  whole afterwards.
- The description says what was watched live and what was only read, and
  what is left.
- New lessons go in `references/lessons.md` under their step.
