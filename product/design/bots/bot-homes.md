# A bot's home: its own folder on its host

**Status: proposed 2026-12-12, at the owner's ask.** The owner finds the
bots buggy and weaker than an agent with a computer of its own, and asked
to move them toward OpenClaw's shape: each bot a folder on a host, with its
scripts, its skills and its `AGENTS.md`, organized as carefully as a
session's worktree. The evidence is
[`../../research/bots-with-a-computer.md`](../../research/bots-with-a-computer.md).
Three fresh reviews of the first draft (security, layout, fit with the
code) shaped this version.

This note decides the folder first (§2, §3): what is in it, who writes each
file and what Oppenheimer keeps a snapshot of. §4 covers how a turn runs there,
§5 the trust it gets, and §7 the order of work, which starts with a spike
that measures before anything moves. Until a slice here is built,
[`bots.md`](bots.md) describes the bot that runs.

It reverses two earlier calls:
- 2026-10-15 (`bots.md`, "Decided"): "the loop runs in Oppenheimer, not on a
  host";
- 2026-11-20 (`../../research/orca-bots.md` §4): "running the bot's loop as
  a CLI session on a host" was listed under "Not to take".

§5 and §6 say what those calls protected, what this keeps and what it gives
up on purpose.

## 1. What a bot is now

| Part | Where | What it holds |
|------|-------|---------------|
| **Its record** | Oppenheimer (Postgres) | Who it is (name, face, group), owner and permissions, the chat, routines and wakes, approval cards, the ledger, and a read-only snapshot of its home (§3.3) |
| **Its home** | A folder on its home host (§2) | Persona, job, memory, skills, commands and files, as plain files under git |
| **Its turns** | The agent CLI the runner starts in the home, one run per turn (§4) | Claude Code or Codex with a shell, reading the home's `AGENTS.md` |

The home is the bot's computer and the only source of what it is and
knows. The record is what keeps it reachable and on the same chat in every
console.

## 2. Where the homes are

```
~/oppenheimer/                                the work folder (../sessions/session-places.md §2)
└── <account-id>/
    └── <workspace-id>/
        ├── repos.noindex/                    stores (unchanged)
        ├── sessions.noindex/<slug>/          sessions (unchanged)
        └── bots/                             the workspace's bot homes on this host
            ├── README.md                     runner: a table of the bots, name → folder
            ├── AGENTS.md                     runner: each folder is one bot's
            └── <bot-id>/                     one bot's home (§3)

~/.oppenheimer/bots/<bot-id>/                 the runner's side of a home, never the bot's to edit
    ├── git/                                  the home's git directory (--git-dir), outside the home
    ├── claude-settings.json                  passed with --settings: permission mode, hooks
    ├── codex.toml                            the same for Codex, passed with -c
    ├── conversation                          the agent's conversation id, for --resume
    └── log/                                  the turns' raw streams, rotated
```

- **Under the workspace, beside sessions.** A bot belongs to one workspace,
  like a session. `bots/` replaces the reserved `agents/<agent-id>/` of
  `../sessions/session-places.md` §2.
- **Named by the bot's id, never its name.** A bot renames itself. A path
  never changes once made, because Claude Code keys `--resume` on the
  working directory. The README names each folder's bot.
- **No `.noindex` on `bots/`.** A person should find a bot's report in
  Spotlight. Only the scratch folder inside a home is `.noindex` (§3),
  because clones and installs land there.
- **One home per bot, on its home host.** Moving the home host moves the
  home (§6). There are never two live copies.
- **What steers the bot lives outside the home.** The settings, the hook,
  the git directory and the conversation id sit in the runner's own home,
  so nothing the bot writes in its folder changes how it is run or what
  the runner does next. This is a placement choice, not isolation (§5):
  it costs nothing and removes a class of mistakes.
- **The commands' old folder moves in.** `run_command` started in
  `<work folder>/bots/<bot-id>/` (`host.exec`'s `BotsDir`). The first
  prepare, with no command running, moves its contents to the home's
  `files/from-commands/`, and `host.exec` starts in the home from then on.

## 3. Inside a home

```
<bot-id>/
├── README.md                  runner        for a person: whose home this is, what each entry holds
├── AGENTS.md                  Oppenheimer   the manual, rewritten before each turn (header says so)
├── CLAUDE.md -> AGENTS.md     Oppenheimer   so Claude Code reads the same manual
├── SOUL.md                    person + bot  who it is: persona, tone, boundaries
├── INSTRUCTIONS.md            person + bot  its job and standing rules
├── USER.md                    Oppenheimer   About you, then the shared facts, each naming the bot that keeps it
├── MEMORY.md                  bot           facts kept in mind, at most 200 lines
├── memory/<topic>.md          bot           facts filed by topic, read when the topic comes up
├── journal/2026/2026-12-12.md bot           the day's log: what it did, learned, promised
├── skills/<name>/             bot           SKILL.md, its scripts and references (Agent Skills)
├── bin/                       bot           its own commands, on its PATH
├── state/                     bot           small machine state between runs (cursors, seen ids), JSON
├── inbox/2026-12-12/          runner        files sent to it in the chat or on a channel
├── files/                     bot           what it made, to keep or to send
├── scratch.noindex/           bot           throwaway: clones, downloads, output
└── .oppenheimer/
    ├── meta.json              runner        {"kind":"bot","id","name","workspace","createdAt"}
    └── skills/oppenheimer-<name>/  Oppenheimer  the built-in skills
.claude/skills/, .agents/skills/  runner    links to skills/* and .oppenheimer/skills/*
```

### 3.1 One table of who writes what

This table is the only place ownership is decided. The runner's code,
the snapshot and Settings all read it (it becomes one descriptor in the
runner, `bothome.Entries`), so a new entry is one row here and one there.

| Entry | Written by | Rewritten | In git | In the snapshot |
|-------|-----------|-----------|--------|-----------------|
| `README.md`, `.oppenheimer/meta.json` | runner | each prepare | no | no |
| `AGENTS.md`, `CLAUDE.md` | runner, with bytes the API renders (§3.2) | before each turn | no | no |
| `USER.md` | runner, from the API's shared memory | before each turn | no | no |
| `.oppenheimer/skills/` | runner, from the API's built-in skills | each prepare | no | no |
| skill links | runner, from the agent catalog | each prepare | no | no |
| `inbox/` | runner, from what was sent to the bot | as it arrives | no | no |
| `SOUL.md`, `INSTRUCTIONS.md` | bot; person through Settings | never | yes | whole |
| `MEMORY.md`, `memory/` | bot; person through Settings | never | yes | whole |
| `skills/` | bot; person through Settings | never | yes | whole |
| `journal/`, `bin/`, `files/` | bot; person on the host | never | yes | listing |
| `state/` | bot | never | yes | no |
| `scratch.noindex/` | bot | cleared when disk is short | no | no |

Two kinds of entry, and one rule for each:

- **Rewritten entries are the runner's.** The bot reads them and never
  keeps an edit. Each opens with a header line saying it is rewritten. A
  bot's edit is put back after the turn, and the next turn is told it was
  undone. `USER.md` changes through `opp memory`, never in the file.
- **Every other entry is the home's own.** Whoever writes it (the bot in a
  turn, the person in Settings or on the host) writes the same file, one
  at a time (§3.3). Nothing else holds a second version.

### 3.2 Each entry

- **`AGENTS.md`, the manual.** Its sections come in a fixed order, so the
  provider's prompt cache keeps it (`bots.md` §2):
  1. this home and its rules;
  2. how a turn goes;
  3. check before you report;
  4. Oppenheimer's commands (§4.2);
  5. what always asks the person;
  6. pointers to `SOUL.md`, `INSTRUCTIONS.md`, `USER.md`, `MEMORY.md`, and
     today's and yesterday's journal.

  The API renders it, from the same prompt policy that builds today's
  system prompt (`bot-prompt.policy.ts`, a pure function of the bot and
  its runtime), and sends the bytes with the turn. The runner writes them
  and decides nothing about their content. For a `host` bot the policy
  leaves out the "closed list" and "no shell" sections. The moment (the
  time, the hosts) stays in the turn's message. Since each turn is a fresh
  run (§4), each turn reads the manual as rendered for it.
- **`SOUL.md`, `INSTRUCTIONS.md`** keep their names and meaning
  (`bots.md` §1), so an existing bot's documents move in unchanged. The
  name and the face stay the record's, since the console draws them while
  the host is off. There is no `IDENTITY.md`.
- **`USER.md`** has two sections: About you, then the shared facts, each
  ending with the bot that keeps it (`— kept by Feynman`). A bot sees what
  it shared and can take it back with `opp memory forget`. Capped at 4,000
  characters (OpenClaw's figure); past that, the newest facts are written
  and the file says how many were left out.
- **`MEMORY.md`** holds one fact per line, `- 2026-12-12 · person · fact`.
  The source (`person`, `bot`, `session`, `mail`, `channel`) is what lets
  the nightly tidy keep the person's own words verbatim, and the snapshot
  say who saved each fact. The manual says to keep it under 200 lines (Orca's
  figure) and to move a topic that grows into `memory/<topic>.md`, with a
  line in `MEMORY.md` pointing there. The tidy (dreaming, `bots.md` §4.1)
  is a turn told to rewrite these files. Its guards stay and are checked
  before the result is kept: the answer must parse, and it keeps at least
  a fifth of the facts. The result is a commit the person can revert.
  Settings → Memory shows the file and edits it as a file, through the
  bot's queue (§3.3).
- **`journal/<year>/<date>.md`** is the day's log, in the person's time
  zone. The bot appends to it. It replaces the log entries that
  `<turn_context>` carries today. The year folder keeps `ls` short after a
  year.
- **`skills/<name>/`** follows the Agent Skills layout (`SKILL.md` with
  `name` and `description` front matter, then `scripts/` and
  `references/`). A script used by one skill lives in that skill. Each
  agent looks for skills in its own folder (Claude Code `.claude/skills/`,
  Codex `.agents/skills/`). That folder is a field of the agent's catalog
  entry (`skillsDir`, beside its launch flags), and the runner links every
  skill in `skills/` and `.oppenheimer/skills/` into the folder the bot's
  agent names. No other place hard-codes it. Built-in skills sit in `.oppenheimer/skills/`,
  so where a skill lives says whose it is. A bot's own skill cannot take an
  `oppenheimer-` name. The cap of 50 own skills stays.
- **`bin/`** holds standalone commands the bot wrote to repeat a job. It is
  on the agent's `PATH`, after the system's folders, so `bin/git` never
  shadows `git`. Each starts with a comment line saying what it does and
  how to call it, so `head -2 bin/*` lists them.
- **`state/`** is what a routine needs between runs ("last mail id seen"),
  as small JSON files, so it does not end up in `MEMORY.md`.
- **`inbox/<date>/`** is where an image or a file sent in the chat or on a
  channel lands, named `<message-id>-<name>`, so the agent opens it like
  any file. Oppenheimer keeps the original; the runner clears days older
  than 30.
- **`files/`** is what the bot made: a report, a CSV, a draft. Sending one
  to the chat is `opp chat send-file`.
- **`scratch.noindex/`** is throwaway. Clones the bot only reads go here;
  a change to a repository is still a worker session on a worktree (§4).

### 3.3 One queue, history and the snapshot

- **Every write to a home goes through the bot's one queue.** A turn, a
  Settings edit and a nightly tidy are each a step in the queue that
  already runs one turn at a time per bot (§4). So a Settings edit never
  lands in the middle of a turn: it waits for the turn to end, then the
  runner writes the file. A Settings edit while the host is offline is
  refused, saying the host is away. The person may also edit on the host;
  that edit is in the files the next step finds.
- **The home is a git repository whose git directory is the runner's**
  (`~/.oppenheimer/bots/<id>/git/`, used with `--git-dir` and
  `--work-tree`, `core.hooksPath` off). The bot never sees a `.git/`.
  After each step the runner commits everything that changed since the
  last commit, as `turn <id>`, `settings <id>` or `tidy <id>`. A step that
  changed nothing makes no commit.
- **Undo is `git revert` of one step's commit.** If a later step touched
  the same lines the revert stops and says which step did. Undo never
  reaches what left the host (a mail sent, a pull request opened).
- **The snapshot.** After each commit the runner sends Oppenheimer the
  entries the table marks for it, whole or as a listing. Oppenheimer
  stores them as received, read-only, to show the bot while its host is
  off and to rebuild the home elsewhere (§6). It never edits, merges or
  parses them back: the home is the source.
- **Limits are checked when the runner commits:** sizes, UTF-8, the skill
  cap and the reserved prefix. A file that breaks one is left out of the
  snapshot, and the next turn is told why.

## 4. Where a turn runs

- **One headless run per turn.** For a bot on the `host` runtime the
  worker sends the turn to the runner, which runs `claude -p --resume
  <conversation> --output-format stream-json` (or Codex's `exec --json`
  resume) in the home, with the settings and hook from the runner's side
  (§2). It streams the events back, and they are translated into chat
  messages by the code that already translates the Claude Agent SDK's
  events (`packages/backend/agents`): the stream is the same `SDKMessage`
  shape. A run ends when its stream ends, which is a fact and not a guess
  read off a terminal. A runner update waits for running turns. Each turn's
  processes are a process group the runner ends with the turn, so nothing
  the bot leaves running outlives it unseen.
- **Oppenheimer keeps the queue.** A message, routine, wake, goal or loop
  is still a `bot_turn` queued in the control plane, one at a time per
  bot, and Stop cancels it on the host. The no-step-limit rule and its
  guards (`bots.md` §2: silence, loops, `adrift`) are applied by the
  worker to the stream.
- **The model.** Anthropic and GLM bots run on Claude Code (GLM through
  `ANTHROPIC_BASE_URL`); OpenAI and ChatGPT bots run on Codex. Each uses
  the host agent's sign-in when it has one, else the workspace's key,
  passed in the run's environment and never written to disk. Grok and
  Gemini bots are the one named exception: they stay on today's engine
  until an agent CLI serves them (§6.1).
- **Code work still goes to sessions.** A change to a repository is a
  worker session on a worktree (`runner sessions run`,
  `../sessions/agent-tools.md`), as Orca hands code to workers.

### 4.1 Who gets the shell

- **The person's own turns run in the home with a shell:** their
  messages, and the routines, wakes, goals and loops they set.
- **Turns for anyone else run on the host too, without a shell and outside
  the home:** contacts, groups and customers on Telegram and WhatsApp, and
  other people's mail (`../channels/answering-on-telegram-and-whatsapp.md`).
  The runner starts the agent in an empty folder of the runner's
  (`~/.oppenheimer/bots/<id>/guest/`), with only the channel's own
  commands allowed (`--allowedTools` of those, every file and shell tool
  denied) and the guest manual the API renders for that caller. A
  stranger's message never reaches a shell or the person's memory. It is
  the same runtime with a different launch, not a second engine.

### 4.2 Oppenheimer's commands

The bot reaches Oppenheimer through `runner mcp`, which the runner already
hands every agent it starts (`../sessions/agent-tools.md`). It grows a
`bot` toolset that calls the API over the runner's link as that bot, so no
API token is put on the host. The same calls are `opp`-style commands for
the shell (`opp chat send-file`, `opp memory forget`). Approval cards stay
where they are today: the API raises them for the actions that always ask
(sending mail, merging), and the console shows them unchanged.

Today's tools are reached through this one, area by area: sessions,
plan and tasks, memory, skills, notify, questions, artifacts, chat effects,
goals and loops, routines and watches, GitHub, mail, calendar, Telegram,
WhatsApp, other bots. **There is no fallback per tool.** A bot moves to
`host` only once the areas its evals use are there (§7). A tool still
missing is simply not offered, and the manual says so; no call is ever
sent back to the old engine. The shell covers what needs no Oppenheimer
data: the web, files, scripts, a program on the host.

## 5. Trust

The owner chose this on 2026-12-12 (`.agents/answers.md`): **a bot on its
host is trusted like the person's own Claude Code session there.** No
separate OS user, no sandbox and no per-turn credential. It runs as the
runner's user, under the agent's permission mode for the bot (auto by
default, as for sessions), with the host's own switches (`runner exec`,
browser, computer) still the person's.

What that means, said plainly:

- The bot can read what the person can read on that machine, other bots'
  homes and the person's own sign-ins included, and could act with them
  (`gh`, `git push`, a mail client) without a card. The cards cover what
  goes through Oppenheimer.
- Content the bot reads (a page, a mail, a file) could steer it. Keeping
  other people's turns off the shell (§4.1) is the one guard against that
  which costs nothing.
- A host to keep more apart is a VM host, when the VM slice lands.

## 6. When the host is away, and moving a home

- **Messages wait.** While the home host is offline, a turn stays queued
  and the chat says "<bot> is away: <host> is offline". It runs when the
  host returns, oldest first. A routine missed by more than its grace
  window is recorded as missed, not run late (Orca's rule). A turn queued
  for a day fails as `host_offline` and says so.
- **Moving a home.** A new home host rebuilds the home from Oppenheimer's
  snapshot, then copies `bin/` and `files/` from the old host if it is online.
  The old host's home is renamed `.moved-<date>` the next time its runner
  connects, and its turns are refused from then on.
- **An always-on home** is a VM host (`../../roadmap.md`).

### 6.1 Two runtimes, for a while

The `oppenheimer | host` switch per bot exists for the spike and the early
slices only, not as the product's long-term shape.

- **Per provider, then gone.** When the evals pass on `host` for a
  provider's bots, `host` becomes the only runtime for that provider, its
  bots are moved, and the old path for it is deleted. Grok and Gemini,
  which no agent CLI serves yet, are the one named exception, and the old
  engine shrinks to them.
- **Rollback is the home and the snapshot staying in place**, not a live
  second code path kept in step. Until a provider is moved, switching a
  bot back loses nothing, because its home and snapshot stay.
- New features after the switch are written once, for `host`.

## 7. Order of work

| Slice | What | Answers |
|-------|------|---------|
| 0 | **Spike.** One bot on `host` by hand: a folder with a generated `AGENTS.md`, its documents and memory written in, one headless run per turn through the runner, the stream mapped to the chat. The eight bot evals (`scripts/evals/bot-*`) on both runtimes, side by side | Is a bot with a shell better at its job? If not, stop here |
| 1 | **The turn transport**: the link messages for a bot turn and its stream, Stop, the guards, owner turns only (§4.1) | A `host` bot chats in the console |
| 2 | **The home on disk**: the layout of §2 and §3, the runner's side, git, the commands folder moved in | Its scripts and skills last between turns |
| 3 | **The snapshot and Settings through the queue** (§3.3) | Settings shows and edits what is on the host |
| 4 | **Oppenheimer's commands** in `runner mcp`, area by area (§4.2), and guest turns (§4.1) | Its tools come back, through one door |
| 5 | **Evals, hard**, per provider; a provider that passes moves its bots and deletes its old path (§6.1) | — |
| 6 | Moving a home, routines while away | — |

## Open questions (defaults applied)

1. **Is the home a git repository?** Default: yes, with the runner's git
   directory outside it (§3.3).
2. **Files or rows for documents and memory?** Default: files on the host,
   the only source; Oppenheimer keeps a read-only snapshot (§3.3).
3. **Which agent?** Default: Claude Code for Anthropic and GLM bots, Codex
   for OpenAI and ChatGPT bots (§4).
4. **Other people's turns on the shell?** Default: no; they run on the
   host with no shell, outside the home (§4.1).
