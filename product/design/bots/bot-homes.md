# A bot's home: its own folder on its host

**Status: proposed 2026-12-12, at the owner's ask.** The owner finds the
bots buggy and weaker than an agent with a computer of its own, and asked
to move them toward OpenClaw's shape: each bot a folder on a host, with its
scripts, its skills and its `AGENTS.md`, organized as carefully as a
session's worktree. The evidence is
[`../../research/bots-with-a-computer.md`](../../research/bots-with-a-computer.md).
This note decides the folder first (§2, §3): what is in it, who writes each
file and what Oppenheimer keeps a copy of. Then it covers how a turn runs
there (§4) and the order of work (§7). Until a slice here is built,
[`bots.md`](bots.md) still describes the bot that runs.

It reverses one decision of 2026-10-15 (`bots.md`, "Decided": "the loop
runs in Oppenheimer, not on a host"). It also reverses one of 2026-11-20
(`../../research/orca-bots.md` §4, "Not to take: running the bot's loop as a
CLI session on a host"). §6 says what those decisions protected and how
this keeps it.

## 1. What a bot is now

A bot is three things:

| Part | Where | What it holds |
|------|-------|---------------|
| **Its record** | Oppenheimer (Postgres) | Who it is (name, face, group), its owner and permissions, the chat as the console draws it, routines and wakes, approval cards, the ledger, and a copy of its home's documents (§3) |
| **Its home** | A folder on its home host (§2) | Its persona, job, memory, skills, scripts and files, as plain files, under git |
| **Its agent** | A process on that host the runner starts in the home (§4) | Claude Code or Codex with a shell, reading the home's `AGENTS.md` |

The home is the bot's computer. The record is what keeps it safe, reachable
and movable.

## 2. Where the homes are

```
~/oppenheimer/                                   the work folder (../sessions/session-places.md §2)
└── <account-id>/
    └── <workspace-id>/
        ├── repos.noindex/                       stores (unchanged)
        ├── sessions.noindex/<slug>/             sessions (unchanged)
        └── bots.noindex/                        the workspace's bot homes on this host
            ├── README.md                        runner: a table of the bots, name → folder
            ├── AGENTS.md                        runner: "each folder is one bot's; work only in yours"
            └── <bot-id>/                        one bot's home (§3)
```

The rules are the work folder's, applied to one more kind of folder:

- **Under the workspace, beside sessions.** A bot belongs to one
  workspace, as a session does. `bots.noindex/` replaces the reserved
  `agents/<agent-id>/` of `../sessions/session-places.md` §2.
- **Named by the bot's id, never its name.** A bot renames itself (§1 of
  `bots.md`). A path never changes once made, because Claude Code keys its
  resume on the working directory (`~/.claude/projects/<cwd>/`). The README
  is how a person finds a bot by name.
- **`.noindex`**, like `sessions.noindex/`. A home's `work/` holds clones
  and installs, which Spotlight would index on a Mac host.
- **One home per bot per host, on its home host only.** A bot that moves
  to another home host moves its home (§5). It never has two live copies.
- **Secrets are never in the home**, as with the rest of the work folder.
  The bot's API token and anything it signs in to live in the runner's own
  home, `~/.oppenheimer/bots/<bot-id>/` (0700). The runner hands it to the
  agent's environment, never as a file in the home.
- **The commands' old folder moves in.** `run_command` started in
  `<work folder>/bots/<bot-id>/`, outside any workspace (2026-11-07). The
  first prepare renames that folder into the bot's home under `files/` as
  `files/from-commands/`, so nothing a command left there is lost.

## 3. Inside a home

```
<bot-id>/
├── .oppenheimer/
│   └── meta.json            runner    {"kind":"bot","id","name","workspace","createdAt"}
├── .git/                    runner    one commit per turn: the home's history
├── .gitignore               runner    work/, .claude/ and .codex/ local state
│
├── AGENTS.md                Oppenheimer   the bot's manual, rewritten each turn
├── CLAUDE.md -> AGENTS.md   Oppenheimer   so Claude Code reads the same manual
├── .claude/settings.json    Oppenheimer   permission mode and the approval hook (§6)
├── .codex/config.toml       Oppenheimer   the same, for Codex
│
├── SOUL.md                  person + bot  who it is: persona, tone, boundaries
├── INSTRUCTIONS.md          person + bot  its job and standing rules
├── USER.md                  Oppenheimer   about the person: the shared memory, read-only here
├── MEMORY.md                bot           facts it keeps, one per line
├── memory/
│   └── 2026-12-12.md        bot           the day's log: what it did, learned, promised
│
├── skills/
│   └── <name>/
│       ├── SKILL.md         bot           what it is for, then the steps
│       └── *.sh|*.py …      bot           the scripts the skill runs
├── scripts/                 bot           its own commands, on its PATH
├── files/                   bot           what it made and keeps: reports, drafts, data
└── work/                    bot           scratch: clones, downloads, output (may be cleared)
```

### 3.1 Four owners, and the rule for each

Every file has one owner. Who writes a file decides whether it is
overwritten, copied to Oppenheimer and shown in Settings.

| Owner | Files | Who may change them | Copied to Oppenheimer | In git |
|-------|-------|---------------------|-----------------------|--------|
| **Runner** | `.oppenheimer/`, `.gitignore` | The runner only | No | `.gitignore` yes |
| **Oppenheimer** | `AGENTS.md`, `CLAUDE.md`, `USER.md`, `.claude/`, `.codex/` | Oppenheimer, on every turn. A bot's edit is overwritten and the bot is told so in `AGENTS.md` | No: Oppenheimer generates them | Yes, so a turn's diff shows what it was told |
| **Person and bot** | `SOUL.md`, `INSTRUCTIONS.md` | Either. The person in Settings, the bot with its editor | Yes, after every turn, with a revision per change | Yes |
| **Bot** | `MEMORY.md`, `memory/`, `skills/`, `scripts/`, `files/`, `work/` | The bot. The person through Settings or the host | `MEMORY.md`, `memory/` and `skills/` yes; `scripts/` and `files/` as a listing; `work/` no | All but `work/` |

The split follows from four questions about a file:

- **Is it ours to regenerate?** If so, the bot may read it but never keeps
  an edit to it. The manual and the permission files are Oppenheimer's:
  a bot that could rewrite its own permissions has none. `USER.md` is the
  memory every bot of the person shares; a bot changes it through
  `opp memory`, never by editing its copy.
- **Is it who the bot is?** If so, both the person and the bot may change
  it, and every change is a revision the person can revert. This keeps
  the 2026-10-15 rule that a bot changes itself without asking.
- **Is it what the bot knows or can do?** Then the bot owns it.
  Oppenheimer copies it so Settings and the chat can show it while the
  host is off, and so a home can be rebuilt on another host.
- **Is it thrown away?** If so, it goes in `work/`: never copied, never
  committed, cleared when the disk is short.

### 3.2 Each file

- **`AGENTS.md`: the manual.** Rewritten by Oppenheimer before each turn,
  in a fixed order of sections, so the provider's prompt cache keeps it
  (`bots.md` §2):
  1. this folder and its rules;
  2. how a turn goes;
  3. check before you report;
  4. Oppenheimer's commands (`opp`) and when to use them;
  5. what always asks the person;
  6. pointers to `SOUL.md`, `INSTRUCTIONS.md`, `USER.md` and `MEMORY.md`,
     and today's and yesterday's `memory/`.

  It carries the rules that `bot-prompt.policy.ts` now builds into a
  system prompt, minus the "closed list" and "no shell" sections: the bot
  has a shell now. Facts of the moment (the time, the hosts) stay in the
  turn's message, never in the file.
- **`CLAUDE.md`** is a link to `AGENTS.md`, as in this repository. Codex
  reads `AGENTS.md` itself.
- **`SOUL.md` and `INSTRUCTIONS.md`** keep today's names and meaning
  (`bots.md` §1), so an existing bot's documents move in unchanged. There
  is no `IDENTITY.md`: the name and face are the record's, since the
  console draws them while the host is off.
- **`USER.md`** is the shared memory, written as facts about the person.
  It is capped at 4,000 characters, OpenClaw's figure. Past that,
  Oppenheimer writes the newest facts and says how many it left out.
- **`MEMORY.md`** holds one fact per line, newest last, each with the date
  it was learned (`- 2026-12-12: invoices go to accounts@…`). The manual
  tells the bot to read the first 200 lines (Orca's figure) and to keep
  the file under that. Dreaming (`bots.md` §4.1) tidies it each night, as
  a turn with no shell that rewrites the file. The result is a commit the
  person can revert.
- **`memory/YYYY-MM-DD.md`** is the day's log, in the person's time zone.
  The bot appends to it. It replaces the log entries that
  `<turn_context>` carries today (`bots.md` §2). The manual says to read
  today's and yesterday's.
- **`skills/<name>/SKILL.md`** uses the open Agent Skills format: front
  matter with `name` and `description`, then the steps, with the skill's
  scripts beside it. Built-in skills (`BOT_BUILT_IN_SKILLS`) are written
  read-only as `skills/oppenheimer-<name>/`, and a bot's own skill cannot
  take such a name. The cap of 50 own skills stays (`bot_skill`).
- **`scripts/`** holds commands the bot wrote to repeat a job. The folder
  is first on the agent's `PATH`. Each script starts with a comment line
  saying what it does and how to call it, so `head -2 scripts/*` lists
  them.
- **`files/`** holds what the bot made for the person or for later: a
  report, a CSV, a draft. Sending one to the chat uses the session's
  `send-file` (`../sessions/agent-tools.md` §1).
- **`work/`** is scratch. Clones the bot reads go here; code changes still
  go to a session on a worktree (§4). The runner clears `work/` when the
  host's disk is under pressure, never while a turn runs.

### 3.3 History

The home is a git repository the runner owns. After each turn the runner
commits what changed, with the turn's id as the message (`turn <id>`), so:

- a revision of `SOUL.md` or `INSTRUCTIONS.md` is a commit, and
  Settings → Instructions reads its history from the copy (§3.1);
- **Undo this turn** in the chat reverts that turn's commit, files and
  memory together;
- a person who edits a file on the host by hand has the edit committed at
  the next turn, as "edited on the host".

The bot never runs `git` on its home. The manual says the history is the
runner's. A worktree session is where the bot does git work.

## 4. Where a turn runs

- **A turn is the agent, in the home, on the home host.** The runner
  starts Claude Code (default) or Codex in the home, as it starts a
  session's agent in its worktree, inside tmux, so a runner update leaves
  it running (`../runner/runner.md` §6). One long-lived agent per bot,
  resumed by its own conversation id, never by "the latest"
  (`.agents/rules/edge-cases.md`).
- **Oppenheimer keeps the queue.** A message, a routine, a wake or a
  channel message is still a `bot_turn` queued in the control plane, one at
  a time per bot. The worker sends it to the runner instead of to an
  engine, and reads the agent's stream back into the chat. The session
  chat's protocol already carries that stream (`../sessions/chat-protocol.md`).
- **The model is the agent's sign-in.** The bot runs on the Claude or
  ChatGPT subscription the host's agent is signed in with, as a session
  does. A workspace key is passed only when the host's agent has no
  sign-in.
- **Code work still goes to sessions.** A change to a repository is a
  worker session on a worktree (`runner sessions run`,
  `../sessions/agent-tools.md`), as Orca hands code to workers. The home's
  `work/` holds clones the bot only reads.

## 5. When the host is away, and moving a home

- **Messages wait.** While the home host is offline, a turn stays queued
  and the chat says "<bot> is away: <host> is offline". It runs when the
  host returns, oldest first. A routine missed by more than its grace
  window is recorded as missed, not run late (Orca's rule). After a day
  the queued turns fail as `host_offline` and say so.
- **The copy is what makes a home movable.** Changing the home host makes
  the runner on the new host rebuild the home from Oppenheimer's copy (the
  documents, memory, skills), then copy `scripts/` and `files/` from the
  old host if it is online. The old home is renamed `.moved-<date>` and
  left for the person to delete.
- **An always-on home** is a VM host, which comes with the VM slice
  (`../../roadmap.md`).

## 6. What the old decisions protected, and how this keeps it

| Protected by the loop in Oppenheimer | Kept here by |
|---|---|
| **Enforced limits.** Sending mail, merging and the like ask the person, by code and not by prompt | The bot reaches Oppenheimer only through `opp`, with a token for the bot whose scopes are its permissions. Ask and the always-ask actions raise the same approval card in the API, whatever the bot types. The shell itself runs under the agent's permission mode (auto by default), and `.claude/settings.json` sends each shell call through a hook that asks the runner, which applies the host's own policy (`runner exec`) |
| **Uptime.** The bot answers while hosts sleep | §5: messages wait and say so; a VM host later. This is the real cost, and the owner accepts it |
| **No server disk reachable.** WebFetch and subagents were turned off on the control plane | The bot's disk is the host's, which the person owns. Nothing runs on the control plane |
| **One permission model** | Unchanged in the console: Allow, Ask and Off per area, now per `opp` command group |

### 6.1 Rolling back

Each bot gets a runtime, `oppenheimer` (today's) or `host`. New bots stay
on `oppenheimer` until slice 3 passes the evals. Switching a bot back
leaves its home on the host and its copy in Oppenheimer, so switching
again loses nothing.

## 7. Order of work

| Slice | What | Who sees it |
|-------|------|-------------|
| 1 | **The home on disk.** The runner prepares `bots.noindex/<bot-id>/` per §2 and §3: marker, folders, guides, git, the old commands folder moved in. `run_command` starts there. | A bot's commands find `scripts/` and `skills/` between turns |
| 2 | **The copy.** Oppenheimer writes `SOUL.md`, `INSTRUCTIONS.md`, `USER.md`, `MEMORY.md` and `skills/` into the home, and reads changes back after each turn. | Settings shows what is on the host |
| 3 | **A turn runs in the home** for a bot on the `host` runtime, with `AGENTS.md`, `opp` and the approval hook | The bot has a shell |
| 4 | **Evals, hard**: the eight bot evals and new ones on both runtimes, side by side | The owner decides whether `host` becomes the default |
| 5 | Moving a home; routines and wakes while away | — |
| 6 | Retire the in-Oppenheimer engine and the tools that `opp` replaces | — |

## Open questions (defaults applied)

1. **Is the home a git repository?** Default: yes, owned by the runner,
   one commit per turn (§3.3).
2. **Are the documents files or rows?** Default: files on the host, with
   Oppenheimer's copy as the backup and for Settings (§3.1).
3. **Which agent?** Default: Claude Code, with Codex as a choice per bot
   (§4).
4. **Does a bot's home live on one host?** Default: yes, its home host
   (§2). Several hosts would need a merge of two memories, which nobody has
   asked for.
