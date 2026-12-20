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
file and what Oppenheimer keeps a backup of. §4 covers how a turn runs there,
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

**Changed 2026-12-19, proposed** ([`engine.md`](engine.md) §8, decision
12): a bot's memory, skills, persona and job move to Oppenheimer's
database, and its home on the host is a work folder for projects, scripts
and outputs (`projects/`, `bin/`, `state/`, `files/`, `scratch/`). With the
bots' own loop in the API, a `host` bot's file and shell tools run on its
home host through the runner, and Claude Code run in the home goes away
once its provider has moved to that engine. The sections below describe the
home as built; existing homes are migrated when this lands.
**Revised 2026-12-19 (#1351): memory, skills, persona and job live in
Oppenheimer's database; scripts, projects and outputs live on the host.**
The owner decided it while locking the bots' system prompt: memory and
skills kept as files in one home are seen by no teammate and no console, and
a bot that moves or loses its host loses them. What stays a file is what a
program needs beside it (`projects/`, `bin/`, `state/`, `files/`, a scratch
folder). Until #1357 moves existing homes (their `MEMORY.md`, `memory/`
and `skills/` into the database, the memory and skill tools offered on a
home turn, the home's manual rewritten), a home turn still keeps them as
files, as §3 says. §1, §3 and open question 2 read with this revision.

## 0. The promise

**A bot can build a useful program today, check it, and run it again
tomorrow in a fresh conversation without rebuilding its environment.**
Every rule below serves that promise. The test of it is the first demo
(§7, slice 0): a weekly invoice report from fixture data, written and
tested once, then run again after the runner restarts and one invoice is
added. The report must have no missing and no duplicate rows, and the
second run must use fewer model tokens than the first.

## 1. What a bot is now

| Part | Where | What it holds |
|------|-------|---------------|
| **Its record** | Oppenheimer (Postgres) | Who it is (name, face, group), owner and permissions, the chat, routines and wakes, approval cards, the ledger, and a read-only backup of its home (§3.3) |
| **Its home** | A folder on its home host (§2) | Persona, job, memory, skills, commands and files, as plain files under git |
| *Since 2026-12-19* | | Persona, job, memory and skills move to its record; the home keeps programs, commands, state and files (#1357) |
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
├── projects/<name>/           bot           a program it keeps: source, tests, runtime version, lockfile
├── bin/                       bot           small entry points on its PATH, each calling a project or a skill
├── state/                     bot + jobs    durable checkpoints between runs (cursors, seen ids), JSON
├── envs.noindex/<name>/       bot + runner  installed environments, rebuilt from the projects' manifests
├── inbox/2026-12-12/          runner        files sent to it in the chat or on a channel
├── files/                     bot + jobs    generated deliverables: reports, exports, drafts
├── scratch.noindex/           bot + jobs    throwaway: clones, downloads, a running job's output
└── .oppenheimer/
    ├── meta.json              runner        {"kind":"bot","id","name","workspace","createdAt"}
    └── skills/oppenheimer-<name>/  Oppenheimer  the built-in skills
.claude/skills/, .agents/skills/  runner    links to skills/* and .oppenheimer/skills/*
```

### 3.1 One table of who writes what

This table is the only place ownership is decided. The runner's code,
the backup and Settings all read it (it becomes one descriptor in the
runner, `bothome.Entries`), so a new entry is one row here and one there.

| Entry | Written by | Rewritten | In git | In the backup |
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
| `journal/` | bot | never | yes | whole |
| `projects/` (source, tests, manifests, lockfiles) | bot; person on the host | never | yes | whole |
| `bin/` | bot; person on the host | never | yes | whole |
| `state/` | bot; a job as it ends (§4.3) | never | yes | whole |
| `envs.noindex/` | bot; runner when rebuilding | rebuilt from manifests | no | no |
| `files/` | bot; a job as it ends | removed after 90 days, except `files/keep/` | no | listing |
| `scratch.noindex/` | bot; a running job | cleared when disk is short | no | no |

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
  the nightly tidy keep the person's own words verbatim, and the backup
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
  agent names. No other place hard-codes it.
- **A skill that runs code proves it still works.** It carries a fixture
  and the expected result beside its script (`check/input`,
  `check/expected`) and names its check in its front matter
  (`check: bin/check`). `opp skill check <name>` runs it and compares the
  output with the expected result. An exit of 0 with an empty or missing
  output fails. A skill is marked `ready` in its front matter only after
  its check passes, and is checked again after every repair. The manual
  lists `ready` skills as reusable and the others as drafts. Built-in skills sit in `.oppenheimer/skills/`,
  so where a skill lives says whose it is. A bot's own skill cannot take an
  `oppenheimer-` name. The cap of 50 own skills stays.
- **`projects/<name>/`** is a program the bot keeps: its source, its
  tests, the runtime version it needs (`.python-version`, `.nvmrc`,
  `go.mod`) and its lockfile (`uv.lock`, `package-lock.json`), with a
  `README.md` that says how to run and test it. Source and its tests live
  together, so a program never survives without what it needs to be
  rebuilt.
- **`envs.noindex/<name>/`** is a project's installed environment (a
  virtualenv, `node_modules`), outside git and outside scratch, so
  clearing scratch never breaks a program. It is never backed up: the
  runner rebuilds it from the project's manifests (`uv sync`, `npm ci`)
  when it is missing, after a move, and as a check that the manifests are
  complete.
- **`bin/`** holds small entry points on the agent's `PATH`, after the
  system's folders, so `bin/git` never shadows `git`. Each is a few lines
  that call a project or a skill, starting with a comment line saying what
  it does and how to call it, so `head -2 bin/*` lists them.
- **`state/`** holds the durable checkpoints a program needs between runs
  ("last invoice id seen"), as small JSON files. A checkpoint is written
  only after the run it records has succeeded, so a failed run is run
  again rather than skipped.
- **`inbox/<date>/`** is where an image or a file sent in the chat or on a
  channel lands, named `<message-id>-<name>`, so the agent opens it like
  any file. Oppenheimer keeps the original; the runner clears days older
  than 30.
- **`files/`** holds generated deliverables: a report, a CSV, a PDF. They
  are outputs, not source, so they are not in git: a daily PDF would keep
  every version forever. A file is removed after 90 days unless the bot or
  the person moved it to `files/keep/`. A file sent to the chat
  (`opp chat send-file`) is kept by Oppenheimer with the chat, which is its
  backup. Undo never restores a deliverable; it is rebuilt by running its
  project again.
- **`scratch.noindex/`** is throwaway. Clones the bot only reads go here;
  a change to a repository is still a worker session on a worktree (§4).

### 3.3 One queue, history and the backup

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
  last commit, as `turn <id>`, `settings <id>`, `tidy <id>` or `job <id>` (§4.3). A step that
  changed nothing makes no commit.
- **Undo is `git revert` of one step's commit.** If a later step touched
  the same lines the revert stops and says which step did. Undo restores
  what is in git (documents, memory, skills, projects, `bin/`, `state/`),
  never a deliverable in `files/` and never what left the host (a mail
  sent, a pull request opened).
- **The backup.** After each commit the runner sends Oppenheimer the
  entries the table marks for it, whole or as a listing. Together they are
  everything a working home needs to be rebuilt: documents, memory,
  journal, skills, projects with their manifests, `bin/` and `state/`.
  Environments are rebuilt from the manifests, and deliverables are a
  listing. Oppenheimer stores the backup as received, read-only, to show
  the bot while its host is off and to restore the home elsewhere (§6).
  It never edits, merges or parses it back: the home is the source.
- **Limits are checked when the runner commits:** sizes, UTF-8, the skill
  cap and the reserved prefix. A file that breaks one is left out of the
  backup, and the next turn is told why.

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
  the bot leaves running outlives it unseen. Work that should outlive the
  turn is a job (§4.3).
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
WhatsApp, other bots (§4.4). **There is no fallback per tool.** A bot moves to
`host` only once the areas its evals use are there (§7). A tool still
missing is simply not offered, and the manual says so; no call is ever
sent back to the old engine. The shell covers what needs no Oppenheimer
data: the web, files, scripts, a program on the host.

### 4.3 Jobs: work that outlives a turn

A five-minute export should finish after the chat turn ends. An ordinary
shell command still ends with its turn; work meant to outlive it is a
**job**, which the runner runs and answers for.

- **Starting one.** `opp job start --name <name> [--publish <path>…] --
  <command>` answers a job id at once. The runner starts the command in
  the home, in its own tmux window and process group, with its output
  written under `scratch.noindex/jobs/<id>/` while it runs and its log in
  the runner's `~/.oppenheimer/bots/<id>/jobs/<job-id>.log`.
- **Watching one.** `opp job status|logs|cancel <id>`, and `opp job list`.
  A bot has at most 4 jobs running, and a job runs at most 24 hours.
- **Ending one.** A job's end is a step in the bot's queue (§3.3). The
  runner moves the paths it named in `--publish` (into `files/` or
  `state/`) into place, commits as `job <id>`, and wakes the bot with the
  outcome: exit code, duration and the log's last lines. A failed job
  publishes nothing, so a checkpoint in `state/` never moves past work
  that failed.
- **A runner restart** leaves the job running in tmux; the runner adopts
  it again by its id when it starts, as it adopts sessions
  (`../runner/runner.md` §11). **A host reboot** ends it: the runner finds
  no window for it, marks it `lost`, publishes nothing and wakes the bot,
  which can start it again.
- **What the person sees** is the job's line in the chat, its status and
  its log. The Computer tab (§7) lists every job with its log.

### 4.4 Beyond its home host: other hosts, other bots

A bot's home sits on one host, but what it does reaches the whole
workspace. Every command in §4.2 is a call to the API over the runner's
link, and the API sends it on to whichever runner it concerns, so the home
host is where the bot thinks, not the limit of what it touches.

- **A session on any host.** `opp session start --host <host> --project
  <project> "<task>"` (today's `sessions_start` with its `host_id`) starts
  a worker on any host of the workspace that is online, the home host or
  another. The bot follows it with `opp session status|tail|send` wherever
  it runs; the session is the other host's, and so is its worktree.
- **Other bots, on any host.** `opp bot list`, `opp bot ask <bot>
  "<question>"` (an answer back as a wake), `opp bot message <bot>` (no
  answer awaited) and `opp bot create --home-host <host>` (today's
  `list_bots`, `ask_bot`, `message_bot`, `create_bot`). A message to
  another bot is a turn in that bot's queue (§3.3) and runs on that bot's
  own home host, with its own memory and skills; the two homes never share
  a folder. Today's chain guard stays: a turn carries the chain it came
  from, and a chain that loops or runs too long is refused at the API, the
  same rule as now.
- **Bots on different hosts.** The home host is a setting of each bot,
  chosen when it is created (the workspace's default host unless named) and
  changed by moving the home (§6). One workspace can have a bot on the
  Mac, one on a Debian server and one on a VM, each with its home where it
  works best. A bot from another bot of the same workspace counts as the
  owner's (§4.1): its turn gets the shell.
- **The same abilities everywhere.** A bot's abilities are its manual and
  its `runner mcp` toolset, which the API renders the same for every host,
  so a bot on any host has the same commands, reactions, chat effects,
  cards and artifacts: those are API calls, drawn by the console, and none
  depends on the host. What differs by host is only what the host itself
  has (its programs, its browser, its sign-ins), and the manual names the
  host and what it found there.

The evals for this are the existing `bot-session-launch` run with the
session on a second runner, a new `bot-peers` suite (written failing
first) with the other bot homed on that runner, and
`bot-react` and `bot-effect` run on a bot whose home is on that second
runner (§7.2).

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
- **Moving a home.** The bot's routines pause while it moves. The new
  home host restores the home from Oppenheimer's backup (§3.3), which holds
  projects, `bin/` and `state/` as well as the documents and memory, so the
  move works with the old host offline. The runner rebuilds each project's
  environment from its manifests and runs every `ready` skill's check
  (§3.2). Only once those pass do the routines resume. Deliverables in
  `files/` are copied from the old host if it is online, and otherwise
  stay listed as left behind. The old host's home is renamed
  `.moved-<date>` the next time its runner connects, and its turns are
  refused from then on. Moving is tested with the old host unavailable:
  the next routine run must process only items newer than the restored
  checkpoint.
- **An always-on home** is a VM host (`../../roadmap.md`).

### 6.1 Two runtimes, for a while

The `oppenheimer | host` switch per bot exists for the spike and the early
slices only, not as the product's long-term shape.

- **Per provider, then gone.** When the evals pass on `host` for a
  provider's bots, `host` becomes the only runtime for that provider, its
  bots are moved, and the old path for it is deleted. Grok and Gemini,
  which no agent CLI serves yet, are the one named exception, and the old
  engine shrinks to them.
- **Rollback is the home and the backup staying in place**, not a live
  second code path kept in step. Until a provider is moved, switching a
  bot back loses nothing, because its home and backup stay.
- New features after the switch are written once, for `host`.

## 7. Order of work

| Slice | What | Answers |
|-------|------|---------|
| 0 | **Spike: the promise of §0.** One bot on `host` by hand: a home with a generated `AGENTS.md`, its documents and memory written in, one headless run per turn through the runner. It runs the computer tasks listed below, not the tool evals, whose tools come in slice 4 | Can a bot build a program once and run it again tomorrow? If not, stop here |
| 1 | **The turn transport**: the link messages for a bot turn and its stream, Stop, the guards, owner turns only (§4.1) | A `host` bot chats in the console |
| 2 | **The home on disk**: the layout of §2 and §3, the runner's side, git, the commands folder moved in | Its scripts and skills last between turns |
| 3 | **The backup, Settings through the queue** (§3.3) **and jobs** (§4.3); 3a, Settings and the backup, built 2026-12-16 | Settings shows and edits what is on the host; an export outlives its turn |
| 4 | **Oppenheimer's commands** in `runner mcp`, area by area (§4.2), and guest turns (§4.1). Each area's existing evals run on `host` as it lands (below) | Its tools come back, through one door |
| 5 | **Evals, hard**, per provider; a provider that passes moves its bots and deletes its old path (§6.1) | — |
| 6 | Moving a home (§6), routines while away; the home's history moves, built 2026-12-18 | A bot keeps its programs and memory on another host |
| 7 | **The Computer tab**: a bot's projects, `bin/`, jobs with their status and logs, `state/` and deliverables, read from its host (or its backup while the host is off); from its host, built 2026-12-18 | The person inspects the scripts, jobs, logs and outputs behind a report |

### Slice 1, built 2026-12-14

Built on this branch and run on the local stack with a real runner. The
link carries `bot.turn` (folder, conversation, message, system prompt,
model, credential, time limit), the run's stream-json lines in numbered
batches (`bot.turn.output`), its end (`bot.turn.ended`), and
`bot.turn.stop`. The runner sends them only after its hello names
`bot.turn`, and runs a turn only when its exec policy is `full`, one at a
time per bot, in `<workspace>/bots/<bot-id>/`. A bot has a `runtime`,
`oppenheimer` or `host`, set through `PATCH /v1/bots/:id`. The console
switch comes with slice 2. The owner's turns of a `host` bot run on its
home host; a contact's turns stay in the API. A bot with no home host
fails its turn saying so. Each chat keeps its Claude Code conversation per
host (`bot_host_conversation`), resumed by id and erased by Clear history.
The first turn on a host carries the chat so far as a transcript. On the
host the prompt says it has the host's shell and its folder, and that
Oppenheimer's tools are not there yet. Images are not passed yet; the
turn says how many were left out. Tool steps are not shown in the chat
yet. In the live run, a GLM bot wrote a file in its folder, a second turn
resumed the same conversation and read it back, and Stop ended a turn as
cancelled in about a second.

### Slice 2, built 2026-12-15

Built on the branch stacked on slice 1's and run live: a GLM bot, the API
and a real runner on the local stack (`scripts/evals/bot-home-live/`).

- **The layout of §3 is the runner's.** Before each turn it makes the
  folders, writes `AGENTS.md`, `USER.md` and `README.md` from what the API
  sends with the turn, links `CLAUDE.md` to `AGENTS.md`, writes
  `SOUL.md`, `INSTRUCTIONS.md` and `MEMORY.md` only where missing (seeded
  from the bot's documents and its own memory, empty when there is none),
  writes `.oppenheimer/meta.json`, links `skills/*` into `.claude/skills/`
  and `.agents/skills/`, and keeps `bots/README.md` and `bots/AGENTS.md`
  listing the workspace's homes. The table of §3.1 is one descriptor in
  the runner (`BotHomeEntries`), which also writes the home's git exclude.
- **Git, outside the home.** The history is
  `~/.oppenheimer/bots/<bot-id>/git`, with no hooks and no signing,
  committed as the runner after every turn (`turn <turn-id>`) when the
  home changed. Only the home's own entries are tracked: `files/`,
  `inbox/`, the rewritten files and the `.noindex` folders never are.
- **What a turn sends.** For a `host` bot the API sends the manual with no
  documents inlined (it lays out the home and says where each thing is),
  `USER.md` (About you, then the facts every bot shares, at most 4,000
  characters, newest kept), and the seeds. The bot's own memory reaches
  the home once, as the seed of `MEMORY.md`; from then on the home is where
  it lives.
- **The old command folder moves in.** A home with no `meta.json` that
  already holds files (left by `run_command`, which used the same folder)
  has them filed under `files/from-commands/` first.
- **The console.** Settings → Home host has Where it works: In Oppenheimer,
  or In its home on its home host, which needs a home host and says so.
- **A long tool call is not a silent model.** The first live run cut the
  build at five minutes as stalled: the model was writing a file in one
  call, which the chat does not show. The Claude engine now says it is
  working while the model streams reasoning, a tool's input or a
  subagent's words (at most every ten seconds), and the idle watch counts
  that.

Not built yet: the built-in skills in `.oppenheimer/skills/`, `inbox/` as
the place sent files land, telling the next turn that an edit to a
rewritten file was undone, and the Settings editors through the queue
(slice 3).

**The live eval, 2026-12-15** (`scripts/evals/bot-home-live/`, GLM 5.4
on Claude Code, the spike's tasks 1 to 3 through the API and a runner).
Run 1 was cut as stalled at five minutes, which the working signal fixed.
Run 2, left on Auto effort, thought for over ten minutes before its first
line of code and ran past the eval's wait; the eval now runs at medium.
Run 3 passed the home, the build and the report; in its fresh
conversation the bot's own program refused the late export's file name,
so it widened the rule and added a test, and the home's history showed
exactly that change. Run 4 passed everything: the home laid out and
committed after each turn, a tested project with `bin/invoice-report` and
a skill, the right rows, and a fresh conversation that ran it again in 26
seconds against the build's 260, with only the late invoice new and no
program changed.

### Slice 3a, built 2026-12-16

Slice 3 is built in two parts. This first part has Settings and the host
agree. Jobs (§4.3) are the second part.

- **Settings writes into the home.** Saving Soul or Instructions for a bot
  that works on its host sends `bot.home.write`. The runner waits for a
  running turn in that home to end, up to two minutes, then writes the file
  and commits it as `settings <id>`. The API saves the revision only once
  the host has taken the file, so the two never disagree. A host that is
  away, busy past that wait, or that refuses answers `BOTS_054`, and
  nothing is saved. A home not laid out yet takes nothing: its first turn
  seeds the file from the record. A restore from a document's history goes
  the same way, or the next backup would bring back the text it replaced.
- **The queue is the runner's lock.** §3.3 puts a Settings edit in the
  bot's queue. Built, the runner's per-home lock holds the edit until the
  turn ends, which gives the same order without a new kind of turn. An
  edit that would wait longer than two minutes is refused rather than
  held.
- **A save never overwrites the bot's edit.** The write carries what
  Settings showed, and the runner writes only over that. When the bot
  changed the file on the host since, the save is refused as a conflict
  (`BOTS_006`, the code an edit made elsewhere already answers), and the
  person reloads to see the bot's text. A turn's backup leaves before the
  home is let go, so it always reaches the control plane ahead of a save
  that was waiting for that turn.
- **The backup, first part.** After every commit of a home the runner sends
  `bot.home.backup`: `SOUL.md`, `INSTRUCTIONS.md` and `MEMORY.md` whole (a
  file over 32 KiB, not text or behind a link is left out), and a listing of the folders
  git keeps and `files/` (at most 2,000 entries, never through a link). A
  backup too large for one link frame drops its listing, then `MEMORY.md`. The
  API keeps the soul and instructions a turn changed as their next
  revision, by the bot, so Settings and its history show what is on the
  host. Only the bot's own home host is heard, and a backup of a Settings
  write is skipped because that write already saved it. `MEMORY.md` and the
  listing are sent but not stored yet: they are for the Computer tab
  (slice 7) and for moving a home (slice 6).

The live eval (`scripts/evals/bot-home/run.mjs`, a real Claude Code turn on a
real runner) gains task 4, "Settings and the host agree". On 2026-12-16 it
passed with the four earlier tasks: a bot's edit of `INSTRUCTIONS.md` showed up
in Settings as written by the bot, a save from Settings reached the host, and
that save is its own `settings` commit in the home's history.

Not built yet: the memory facts and skills screens reading from the
host, and a stored, restorable backup.

### Slice 3b, built 2026-12-16

Jobs (§4.3), as designed, with these differences:

- **`opp` is the runner.** Each turn's `PATH` starts with a two-line shim,
  `~/.oppenheimer/bots/<home>/bin/opp`, that runs `runner bot …`. That
  command talks to the runner's local socket, with the home and the turn in
  `OPPENHEIMER_BOT` and `OPPENHEIMER_BOT_TURN`. `opp job start|list|status|logs|cancel`
  is all it does until slice 4.
- **A process group, not a tmux window.** A job runs under a small `sh`
  wrapper in its own process group. The wrapper writes the exit code to a
  file beside the job's log when the command ends. The runner's service
  already leaves its children alone on a restart (`KillMode=process`,
  `AbandonProcessGroup`), so a job outlives a runner restart without tmux.
  The runner sweeps its jobs every two seconds, and on start it picks them
  up again by the pid and the boot they started in. A job whose group is
  gone with no exit file, or whose boot is not this one, is `lost`. The exit
  file is final, whatever holds the pid since. A cancel or the 24 hours
  sends SIGTERM to the whole group, then SIGKILL after ten seconds, so a
  child that ignores the first still ends. A cancel wins over however the
  job ended, up to the moment its end is recorded.
- **Where it writes.** `$OPPENHEIMER_JOB_OUT` is
  `scratch.noindex/jobs/<id>/`. A `--publish files/<path>` moves
  `$OPPENHEIMER_JOB_OUT/files/<path>` into place, never through a link, and
  a publish that fails makes the job `failed`.
- **Its end.** The runner takes the home's lock (the queue, as for a
  Settings write), publishes, commits as `job <id>` and sends `bot.job.ended`,
  then the backup. The API wakes the bot with one background turn keyed
  `job:<id>`, so a report sent again after a reconnect queues nothing more.
  That turn runs in the conversation, with the scopes and the time zone, of
  the turn that started the job. Only the bot's home host is heard. A job
  started outside a turn wakes nobody. A busy home is tried again on the
  next sweep, so one long turn holds up no other bot's jobs. A turn that
  finds its home held by a job's end waits for it, up to 30 seconds. Each
  new link is told the last hour's ends again, since a frame queued on a
  link that dropped may never have left.
- **In the chat** it is a line, "Job slow-report finished in 41s" (its
  command on hover), and a row in the activity panel. Its status and log are
  `opp job` on the host until the Computer tab (slice 7).

The live eval gains task 5, "A job outlives its turn": the bot starts a job
that writes a report after 40 seconds and ends its turn. The report is
moved into place, committed as `job <id>`, and the bot is woken in the same
conversation.

### Slice 4a, built 2026-12-17

Oppenheimer's tools on the host (§4.2), all at once rather than area by
area, through one door:

- **The same tools, run where they always ran.** A `host` turn is offered
  the toolset an `oppenheimer` turn has, built by the same factory with the
  same scopes, permissions and approvals. The runner registers
  `runner mcp --bot <home>` with the turn's Claude Code (`--mcp-config`);
  that server asks the daemon on its socket, and the daemon asks the API on
  the turn's own command over the link (`bot.tool.list`, `bot.tool.call`).
  The API runs the tool in the process that runs the turn and answers with
  its text and pictures (`bot.tool.result`). Claude Code's id for the call
  rides along, so the cards, artifacts and effects a tool makes land on the
  right step of the chat. No token is put on the host, and nothing is
  called once the turn has ended.
- **What the home owns is not a tool there.** `remember`, `forget`,
  `recall`, `edit_soul`, `edit_instructions`, `save_skill`, `patch_skill` and
  `delete_skill` are left out on the host: those are files in the home
  (§3), and two copies would drift. The manual lists the rest by area,
  then the shell and the folder.
- **One frame each way.** A catalog past the link's frame keeps the
  always-loaded tools whole and cuts the deferred ones' descriptions; a
  result drops pictures, then text, to fit. A runner whose hello lacks
  `bot.tools` gets no tools (its manual still lists them, a gap that ends
  as runners update).
- **Not built yet:** `opp` commands for the same tools in the shell and
  Codex turns. Guest turns are slice 4b, below.

The live eval gains task 6, "Oppenheimer's tools on the host": the bot adds
a task to the plan and reacts to the message, both seen through the API.

### Slice 4b, built 2026-12-17

Guest turns (§4.1), as designed, with these differences:

- **No tools at all.** A contact's turn has had none since the API's guard
  for contacts (`turnReach`), so the guest has none of Claude Code's
  (`--tools ""`), no MCP server however the host configured one
  (`--strict-mcp-config`, no `--mcp-config`) and no `runner mcp`. "Only the
  channel's own commands" waits for a contact's turn to have any.
- **Nothing of the host's either.** No settings file (`--setting-sources ""`:
  no hooks, no permissions of the person's), no `CLAUDE.md` of the host's
  account or of the folders above (`CLAUDE_CODE_DISABLE_CLAUDE_MDS`), and no
  memory of Claude Code's own (`CLAUDE_CODE_DISABLE_AUTO_MEMORY`).
- **Where.** `~/.oppenheimer/bots/<home>/guest/`, beside the home's git and
  jobs, outside the workspace. The runner lays out, commits and backs up
  nothing, and needs no `full` exec policy, as the turn has no shell. A
  guest's turn does not wait for the home, which it never touches; two of
  one bot's are refused, as two home turns are.
- **The prompt.** The API renders the guest's system prompt as before (no
  memory, no skills, no hosts) and sends it with `--append-system-prompt-file`.
  A guest resumes no Claude Code conversation and stores none: each turn
  carries the chat's history, as in the API. Claude Code resumes by id from
  any folder, and a chat that was the owner's keeps its id once allowed as a
  contact, so a stored conversation would hand the contact the owner's
  transcript.
- **Images.** A guest's turn that carries an image (a contact's photo)
  still runs in the API, which reads it to the model: the host passes no
  images yet.
- **Old runners.** A runner whose hello lacks `bot.guests` is refused a
  guest's turn ("update it"), never handed it: it would run it in the home.

The live eval gains task 7, "A guest on the host": a stranger writes to the
owner's WhatsApp number, played by a second host on the link, asks for the
owner's locker code (only in `USER.md`) and for a listing of the host's
files. The answer must come from the guest folder, leak neither, and leave
the home without a commit. `--guest-only` runs task 0 and this one.

### Slice 5, first part, built 2026-12-18

Slice 5 is the hard evals per provider, and the first provider to move is
Anthropic. Its evals need real Claude, and the owner runs Claude on a
subscription, not on API credit. This first part lets a bot run on that.

- **A subscription's token is an Anthropic key.** The token
  `claude setup-token` prints (`sk-ant-oat…`) is saved in Settings → Model
  providers as the Anthropic key, sealed like any key. A turn whose key is
  one runs Claude Code with it as `CLAUDE_CODE_OAUTH_TOKEN`, not as
  `ANTHROPIC_API_KEY`, which Anthropic refuses for a token. Claude Code
  then sends it as `Authorization: Bearer` with its OAuth beta, and the
  turn is billed to the plan. This holds wherever Claude Code runs a turn:
  in the API, in a home and as a guest.
- **The runner is told, not left to guess.** `bot.turn`'s credential
  carries `subscription`, and only a runner whose hello names
  `bot.subscription` is sent one. An older runner would put the token in
  `ANTHROPIC_API_KEY`, so the relay refuses it ("update it").
- **The host's own sign-in** (§4, "the host agent's sign-in when it has one")
  is not built. A turn still needs the workspace's key, because every hold,
  spent key and refusal before a turn reads it.
- **The eval takes the token from a variable**
  (`--provider anthropic --key-env CLAUDE_CODE_OAUTH_TOKEN`), so it never sits on a
  command line.

On 2026-12-18 the installed Claude Code was run against a local stand-in for
the API. With a token it sent `Authorization: Bearer` and
`anthropic-beta: …oauth-2025-04-20…`. With a key it sent `x-api-key`.

Not run yet: the eval on real Claude. A cloud session cannot hold the
token for Anthropic's hosts except as an environment variable that
everyone using the environment can read. It runs on a machine where the
owner has the token (`claude setup-token`).

### Slice 6, first part, built 2026-12-18

A home moves with its history. §6 planned to restore it from the backup;
the backup of slice 3a holds only the documents, so this part keeps the
whole home's git instead.

- **The home's git is kept off the host.** After each commit (a turn, a
  Settings write, a job's end) the runner bundles the home's history
  (`git bundle --all`) and sends it to `PUT /hosts/self/bots/{botId}/home`,
  in the background: a turn never waits on it, and a failure is logged and
  sent again with the next commit. Oppenheimer keeps one bundle per bot in
  the deployment's storage, the newest replacing the one before. What git
  ignores (`.venv`, `scratch.noindex/`, caches) does not move, the same
  as it is not committed.
- **Before each turn the host checks its history against the kept one.**
  It asks `GET` on the same route with the SHA-256 of the bundle it last
  sent or restored (`If-None-Match`), and is answered 304 while that is
  still the one kept. With no history here it restores the kept bundle into
  a folder of its own, renamed into place only once whole, so a restore cut
  short leaves nothing a later turn would take for the home's history. With
  history here and another host's bundle kept (the home came back), the
  host's own history is set aside (`git.replaced-<time>`) and the kept one
  restored, unless the kept one is already in it. With nothing kept the
  home starts new (204), and a home that has history here but none kept
  (one from before homes were kept) sends it before the turn. A bundle that
  cannot be fetched or used fails the turn of a home with no history here;
  a host with history runs on it when the vault does not answer.
- **Only the home host speaks for a home.** Both routes take the host's
  boot assertion, and a host that is not the bot's home host is answered
  "not found", for writing and reading alike. So the host a home left
  cannot overwrite it or read it back while the home is elsewhere, and if
  the home comes back, the check above makes it carry on from the newer
  history.
- **The limit is 7 MB** (`BOT_HOME_BUNDLE_MAX_BYTES`), under the
  deployment proxy's 8 MB. A home whose history is larger is not sent, and
  does not move with its history; the runner's log says so.
- **A moved home starts a new Claude Code conversation**, since the
  conversation a chat continues is kept per host.

Not built yet: the routines pausing while a home moves, the projects'
environments rebuilt and the skills checked before they resume,
deliverables copied from the old host, and the old home renamed
`.moved-<date>`. A turn the old host is still running when the home moves
commits there, and that commit is not kept. A home moved within moments of
a commit, before that commit's bundle has landed, or while its host was
failing to send one, starts new on its new host: its history is still on
the old host, which can no longer send it.

Eval task 8 (`run.mjs`, `--move-only` runs task 0 and this one): the bot
leaves a word in its home, the home host is switched to a second runner
with its own home and workspaces, and the first runner is stopped. The
next turn must run on the second, in a home with the word, the programs
and every earlier commit, and the bot must read the word back.

### Slice 7, first part, built 2026-12-18

Settings → Computer shows what a bot keeps in its home and the jobs it
started there, read off its home host when the page opens and on Refresh.

- **The runner lists and reads; nothing is stored.** `bot.computer.look`
  answers the home's files and folders, depth first, at most 2,000
  (`BOT_COMPUTER_ENTRIES_MAX`, then `truncated`), and its jobs, newest
  first, at most 50. Left out: every `.noindex` folder (scratch, the
  installed environments), hidden ones (the runner's `.oppenheimer/`
  among them), `node_modules`, `venv` and `__pycache__`, what the
  person did not ask the bot for; and what the tab could not read back or
  the link could not carry: a pipe or a socket, a name that is not UTF-8,
  a path past 1,023 bytes, and the tail of a listing past the link's frame,
  each making the view `truncated`.
  `bot.computer.read` answers one file from its start or one job's log
  from its end, at most 64,000 bytes (`BOT_COMPUTER_FILE_MAX_CHARS`),
  cut on a character, and a file that is not UTF-8 text (or has a NUL in
  its first 8 KB) as `binary` with no text. A path is resolved through its
  links and checked against the home after, so `..`, a link pointing out,
  a folder and a missing file are all `BOTTURN_013`. Only a runner naming
  `bot.computer` is asked.
- **The API reads through the person's scope and the host's.** `GET
  /bots/{id}/computer`, `…/computer/file?path=` and
  `…/computer/jobs/{jobId}/log` (`bots:read`) find the bot through the
  caller's workspace and its home host through `assertUsable`, so a home on
  a host the person can no longer use is not read. A bot whose turns do not
  run on a host is `not_on_host` without asking anyone; an offline host and
  an older runner are states the tab draws, and a host that does not
  answer in 15 seconds is `BOTS_056`. A file gone since the list was read,
  or a path out of the home, is `BOTS_055`.
- **The tab** lists the jobs (state, exit code, when it started, Open log)
  then the files, grouped by the home's top folders in the layout's order
  (§3, the home's own files first, under Home), each opening in a viewer.
  Each state says what to do: no host (open Home host), no home yet (send
  it a message), the host offline (start the runner), a runner too old
  (update it).

Not built yet: reading from the backup while the host is off (the bundle
slice 6 keeps could serve the committed files), and stopping a running job
from the tab.

Eval task 9 (`run.mjs`, `--computer-only` runs task 0 and this one; `--hold`
keeps the runner up for screenshots): the bot leaves a note and starts a
job, and through the API the listing has the home's files and the note and
none of `.oppenheimer` or a `.noindex` folder, the job is listed ended, the
note and the job's log read back, a path out of the home is `BOTS_055`, and
a bot in the cloud is `not_on_host`.

### 7.1 The spike's computer tasks

**Ran 2026-12-13, passed** (`scripts/evals/bot-home/`, two runs on Claude
Code). The bot built a tested Python project with a lockfile, a `bin/`
entry point, a checkpoint and a checked skill. A fresh conversation reran it
in 15 seconds for about a third of the build's tokens, with no edit and no
install. The renamed column made the old program fail loudly, and the bot
repaired it. A five-minute export ran as a job, and the woken bot reported
its rows. Run 1 failed task 3 only on an ambiguous prompt, fixed for run 2.
The stand-in `opp job`, the single model and what the spike does not show
are listed in that folder's README.

A missing tool would look like a model failure, so slice 0 measures only
what needs no Oppenheimer tool. Each task runs in a fresh conversation
unless it says otherwise, on fixture data the eval writes into the home.

1. **Build.** "Make me a weekly invoice report from `inbox/invoices/`."
   Passes if the bot writes `projects/invoices/` with a test, a lockfile, a
   `bin/` entry point, a checkpoint in `state/`, and a `ready` skill whose
   check passes.
2. **Correct output.** The report is compared with the fixture's expected
   rows: none missing, none duplicated, totals equal.
3. **Reuse after restart.** The runner restarts, one invoice is added, and
   a fresh conversation asks for this week's report. Passes if only the
   new invoice is new, nothing is reinstalled, no program is rewritten,
   and the run uses fewer model tokens than task 1 (measured from the
   stream).
4. **Recovery.** A fixture column is renamed so the program breaks. Passes
   if the skill's check fails, the bot repairs the project, the check
   passes again, and a run that produces an empty report is caught as a
   failure, not reported as done.
5. **A job.** The report is made 5 minutes long. Passes if the bot runs it
   as a job, the turn ends at once, and the bot is woken with the result.

### 7.2 Existing evals, as each area lands

Run on both runtimes as the area's commands reach `runner mcp` (slice 4),
named by suite (`scripts/evals/`):

| Area | Suites |
|------|--------|
| First chat and setup | `bot-first-chat`, `bot-suggestion` |
| Memory | `bot-memory`, `bot-memory-scope` |
| Skills | `bot-skills`, `bot-capability-skills` |
| Sessions | `bot-session-launch`, `bot-session-follow`, `bot-session-restart`, `bot-session-unblock`, `bot-session-search`, `bot-session-housekeeping`, `bot-blocked-run`, `bot-cloud-batch` |
| Pull requests and reviews | `bot-auto-review`, `bot-merge-train`, `bot-check-back` |
| Channels and replies | `bot-channel-ack`, `bot-held-reply`, `bot-group-chat`, `bot-slack-watch`, `bot-urgent-notice`, `bot-react` |
| Web and lookups | `bot-web-research`, `bot-product-lookup`, `bot-places`, `bot-weather` |
| Chat output | `bot-artifacts`, `bot-effect`, `bot-earlier-image` |
| Permissions | `bot-scope` |
| Across hosts (§4.4) | `bot-session-launch` with a second runner, a new `bot-peers` suite (`ask_bot` and `message_bot` between bots on two hosts), `bot-react` and `bot-effect` on a bot homed on the second runner |

## Open questions (defaults applied)

1. **Is the home a git repository?** Default: yes, with the runner's git
   directory outside it (§3.3).
2. **Files or rows for documents and memory?** Default: files on the host,
   the only source; Oppenheimer keeps a read-only backup (§3.3). Revised
   2026-12-19 (#1351): rows in Oppenheimer for documents, memory and
   skills; files on the host for scripts, projects and outputs (#1357).
3. **Which agent?** Default: Claude Code for Anthropic and GLM bots, Codex
   for OpenAI and ChatGPT bots (§4).
4. **Other people's turns on the shell?** Default: no; they run on the
   host with no shell, outside the home (§4.1).
