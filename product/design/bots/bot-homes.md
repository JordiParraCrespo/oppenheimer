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
file and what Oppenheimer keeps a copy of. §4 covers how a turn runs there,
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
| **Its record** | Oppenheimer (Postgres) | Who it is (name, face, group), owner and permissions, the chat, routines and wakes, approval cards, the ledger, and a copy of its home's documents and memory (§3.3) |
| **Its home** | A folder on its home host (§2) | Persona, job, memory, skills, commands and files, as plain files under git |
| **Its turns** | The agent CLI the runner starts in the home, one run per turn (§4) | Claude Code or Codex with a shell, reading the home's `AGENTS.md` |

The home is the bot's computer. The record is what keeps it reachable,
movable and on the same chat in every console.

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

### 3.1 Four owners

Each entry has one owner. The owner decides whether a file is overwritten,
copied to Oppenheimer and shown in Settings.

| Owner | Entries | Changed by | Copied to Oppenheimer | In git |
|-------|---------|------------|-----------------------|--------|
| **Runner** | `README.md`, `.oppenheimer/meta.json`, `inbox/`, the skill links | The runner only | `inbox/` is already Oppenheimer's | No |
| **Oppenheimer** | `AGENTS.md`, `CLAUDE.md`, `USER.md`, `.oppenheimer/skills/` | Oppenheimer, before each turn | Generated from Oppenheimer | No: generated, the turn's record keeps what the bot was told |
| **Person and bot** | `SOUL.md`, `INSTRUCTIONS.md` | Either: the person in Settings, the bot with its editor | Yes, a revision per change | Yes |
| **Bot** | `MEMORY.md`, `memory/`, `journal/`, `skills/`, `bin/`, `state/`, `files/`, `scratch.noindex/` | The bot; the person through Settings or on the host | `MEMORY.md`, `memory/`, `skills/` whole; `bin/` and `files/` as a listing; `journal/`, `state/` and scratch no | All but `scratch.noindex/` and files over 5 MB |

The split comes from four questions:

- **Is it ours to regenerate?** Then the bot reads it and never keeps an
  edit. Each generated file opens with a header line saying it is
  rewritten. After a turn, the runner compares it, puts it back and tells
  the bot on its next turn that the edit was undone: a model follows a
  header on the file it opens better than a rule in another file.
  `USER.md` is the memory every bot of the person shares; a bot changes it
  with `opp memory` (§4.2), never in its copy.
- **Is it who the bot is?** Then both may change it, and each change is a
  revision the person can revert (the 2026-10-15 rule that a bot changes
  itself without asking stays).
- **Is it what the bot knows or can do?** Then the bot owns it.
  Oppenheimer keeps a copy so Settings and the chat show it while the host
  is off, and so the home can be rebuilt elsewhere.
- **Is it thrown away?** Then it goes in `scratch.noindex/`: never copied,
  never committed, cleared when the host's disk runs short, never during a
  turn.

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

  It carries what `bot-prompt.policy.ts` builds today, minus the "closed
  list" and "no shell" sections. The moment (the time, the hosts) stays in
  the turn's message. Since each turn is a fresh run (§4), each turn reads
  the manual as rewritten for it.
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
  the nightly tidy keep the person's own words verbatim, and Settings say
  who saved each fact. The manual says to keep it under 200 lines (Orca's
  figure) and to move a topic that grows into `memory/<topic>.md`, with a
  line in `MEMORY.md` pointing there. The tidy (dreaming, `bots.md` §4.1)
  is a turn told to rewrite these files. Its guards stay and are checked
  before the result is kept: the answer must parse, and it keeps at least
  a fifth of the facts. The result is a commit the person can revert.
  Oppenheimer parses the copy back into facts with stable ids, so Settings
  → Memory can still edit or forget one fact at a time.
- **`journal/<year>/<date>.md`** is the day's log, in the person's time
  zone. The bot appends to it. It replaces the log entries that
  `<turn_context>` carries today. The year folder keeps `ls` short after a
  year.
- **`skills/<name>/`** follows the Agent Skills layout (`SKILL.md` with
  `name` and `description` front matter, then `scripts/` and
  `references/`). A script used by one skill lives in that skill. Claude
  Code finds skills in `.claude/skills/` and Codex in `.agents/skills/`, so
  the runner keeps links there to every skill in `skills/` and
  `.oppenheimer/skills/`. Built-in skills sit in `.oppenheimer/skills/`,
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

### 3.3 History and the copy

- **The home is a git repository whose git directory is the runner's**
  (`~/.oppenheimer/bots/<id>/git/`, used with `--git-dir` and
  `--work-tree`, with `core.hooksPath` off). The bot never sees a `.git/`.
  Version control of its own work happens in worktree sessions.
- **Before a turn**, the runner commits anything changed by hand on the
  host as "edited on the host", then applies the person's Settings edits
  that waited, as a commit of their own. Edits from Settings are never
  applied while a turn runs: they wait for it to end, so the bot never
  works on a file that changes under it.
- **After a turn**, the runner commits what changed as `turn <id>` and
  sends Oppenheimer the changed copied files. **Undo this turn** reverts
  that commit, if no later commit touched the same files; otherwise it says
  which later turn did. Undo never reaches what left the host (a mail
  sent, a pull request opened).
- **A quiet turn that changed nothing makes no commit.**
- **Oppenheimer's copy is checked as it is read back:** sizes, UTF-8, the
  skill cap and the reserved prefix. A file that breaks a limit is kept on
  the host, not copied, and the bot is told why on its next turn.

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
  Gemini bots stay on the `oppenheimer` runtime until an agent CLI serves
  them.
- **Code work still goes to sessions.** A change to a repository is a
  worker session on a worktree (`runner sessions run`,
  `../sessions/agent-tools.md`), as Orca hands code to workers.

### 4.1 Who gets the shell

- **The person's own turns run in the home:** their messages, and the
  routines, wakes, goals and loops they set.
- **Turns for anyone else stay on the `oppenheimer` runtime**, with the
  fixed tools they get today: contacts, groups and customers on Telegram
  and WhatsApp, and other people's mail (`../channels/answering-on-telegram-and-whatsapp.md`).
  This is not isolation: a stranger's message should not reach a shell on
  the person's machine. It is one `if` in the worker.

### 4.2 Oppenheimer's commands

The bot reaches Oppenheimer through `runner mcp`, which the runner already
hands every agent it starts (`../sessions/agent-tools.md`). It grows a
`bot` toolset that calls the API over the runner's link as that bot, so no
API token is put on the host. The same calls are `opp`-style commands for
the shell (`opp chat send-file`, `opp memory forget`). Approval cards stay
where they are today: the API raises them for the actions that always ask
(sending mail, merging), and the console shows them unchanged.

Today's tools are reached through this one at a time: sessions,
plan and tasks, memory, skills, notify, questions, artifacts, chat effects,
goals and loops, routines and watches, GitHub, mail, calendar, Telegram,
WhatsApp, other bots. A tool not yet there leaves the bot on the
`oppenheimer` runtime for that work. The shell covers what needs no
Oppenheimer data: the web, files, scripts, a program on the host.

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
  copy, then copies `bin/` and `files/` from the old host if it is online.
  The old host's home is renamed `.moved-<date>` the next time its runner
  connects, and its turns are refused from then on.
- **An always-on home** is a VM host (`../../roadmap.md`).

### 6.1 Rolling back

Each bot gets a runtime, `oppenheimer` (today's) or `host`, and new bots
stay on `oppenheimer` until the evals say otherwise (§7). Switching a bot
back leaves its home and its copy in place, so switching again loses
nothing.

## 7. Order of work

| Slice | What | Answers |
|-------|------|---------|
| 0 | **Spike.** One bot on `host` by hand: a folder with a generated `AGENTS.md`, its documents and memory written in, one headless run per turn through the runner, the stream mapped to the chat. The eight bot evals (`scripts/evals/bot-*`) on both runtimes, side by side | Is a bot with a shell better at its job? If not, stop here |
| 1 | **The turn transport**: the link messages for a bot turn and its stream, Stop, the guards, owner turns only (§4.1) | A `host` bot chats in the console |
| 2 | **The home on disk**: the layout of §2 and §3, the runner's side, git, the commands folder moved in | Its scripts and skills last between turns |
| 3 | **The copy**: documents, memory (parsed into facts), skills, Settings edits applied between turns | Settings shows and edits what is on the host |
| 4 | **Oppenheimer's commands** in `runner mcp`, area by area (§4.2) | Its tools come back, through one door |
| 5 | **Evals, hard**, and the default runtime for new bots | — |
| 6 | Moving a home, routines while away, retiring tools the shell made redundant | — |

## Open questions (defaults applied)

1. **Is the home a git repository?** Default: yes, with the runner's git
   directory outside it (§3.3).
2. **Files or rows for documents and memory?** Default: files on the host
   are what the bot works from; Oppenheimer's copy, parsed into facts, is
   what Settings edits and what rebuilds a home (§3.3).
3. **Which agent?** Default: Claude Code for Anthropic and GLM bots, Codex
   for OpenAI and ChatGPT bots (§4).
4. **Other people's turns on the shell?** Default: no, they stay on the
   `oppenheimer` runtime (§4.1).
