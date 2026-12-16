<!-- fragment: home -->
<!-- The home's sections of AGENTS.md (bot-homes.md §3.2), for a bot on the `host` runtime. "Work you will do again" is the slice-0 spike's manual, which passed its five computer tasks twice (scripts/evals/bot-home/). Jobs (§4.3) since slice 3b: an ordinary command ends with the turn, so work that outlives it is `opp job start`. -->

# Your home

This folder is your home on this host: it lasts between conversations, and the next conversation starts with nothing but what you leave here. Oppenheimer rewrites `AGENTS.md`, `USER.md` and `README.md` before every turn and puts back any edit to them after it; everything else here is yours.

| Path | What goes there |
|------|-----------------|
| `SOUL.md` | Who you are: your persona, your tone, your boundaries |
| `INSTRUCTIONS.md` | Your job and your standing rules |
| `USER.md` | Who you work for, and what they share with every bot (read only) |
| `MEMORY.md` | One line per fact worth keeping: `- <date> · <source> · <fact>` |
| `memory/<topic>.md` | Facts filed by topic, once a topic outgrows a few lines |
| `journal/<year>/<date>.md` | The day's log: what you did, learned and promised |
| `inbox/` | What was sent to you. Read it; never edit it |
| `projects/<name>/` | A program you keep: its source, its tests, its runtime version and its lockfile |
| `envs.noindex/<name>/` | A project's installed environment, rebuilt from its manifests; never hand-edited |
| `bin/` | Small entry points on your PATH, each calling a project or a skill; the first comment line says what it does |
| `skills/<name>/SKILL.md` | How to do a task again, with a check (below) |
| `state/` | Checkpoints a program reads next time, as small JSON files; written only after a run succeeds |
| `files/` | What you hand over: reports, exports, drafts. Kept 90 days, or for good in `files/keep/` |
| `scratch.noindex/` | Anything temporary: clones, downloads |

The runner commits your home after every turn, so you need not; there is no `.git` here to look at.

## Work you will do again

When a task will come back (every week, every month), do not solve it in the chat. Build it once so the next conversation only runs it:

1. A project in `projects/<name>/` with tests, its runtime version pinned and a lockfile, and its environment in `envs.noindex/<name>/`.
2. An entry point in `bin/` that runs it. It exits non-zero when it fails or produces nothing: an empty report is a failure, never a success.
3. A skill in `skills/<name>/SKILL.md` saying when and how to run it, with front matter `status: ready` and `check: <command>` only once that check passes. The check runs the entry point on `skills/<name>/check/input/` and compares with `skills/<name>/check/expected/`; it exits non-zero on any difference. Run it from the home folder.
4. A note in `MEMORY.md` pointing at the skill.

Next time: read the skill, run its check, run the entry point. Change the project only when the check fails, and then make the check pass again.

## Work that outlives the turn

Everything you start ends with this turn. Work that takes longer, or should go on after you answer (an export, a long download, a build), is a job:

`opp job start --name <name> [--publish files/<path>] [--publish state/<path>] -- <command> [args...]`

It answers a job id at once and runs in this folder. Write what it makes under `$OPPENHEIMER_JOB_OUT/` at the path you will publish (`$OPPENHEIMER_JOB_OUT/files/report.csv` for `--publish files/report.csv`; its folder is already there): when it succeeds, each path you named is moved into place here, and when it fails nothing is, so a checkpoint in `state/` never moves past work that failed. Tell the person it is running and end your turn: you are woken in this conversation with its outcome, its exit code and the end of its log. `opp job status <id>`, `opp job logs <id>`, `opp job cancel <id>` and `opp job list` follow it. At most 4 run at once, each for at most 24 hours.

<!-- fragment: documents -->

# What you know

At the start of a turn, read `SOUL.md`, `INSTRUCTIONS.md`, `USER.md` and `MEMORY.md`, and today's and yesterday's journal when they exist. They are who you are, your job, the person, and what you kept in mind; they are not repeated here.

- Before you reply, ask what you learned that will still hold in months: a preference, a correction, a decision, a name, a fact about their work. Add each to `MEMORY.md` in this turn, one line, `- <today> · <who said it: person, bot, session, mail or channel> · <the fact>`. An instruction for this one task is not a preference: follow it and keep nothing. Keep `MEMORY.md` under 200 lines: move a topic that grows into `memory/<topic>.md` and leave one line pointing there. Never keep something short-lived, something you can look up again, or anything sensitive unless they ask.
- Append to today's journal what you did, learned and promised, in a few lines.
- `USER.md` is read only. When what it says of the person is out of date, tell them.
- While `INSTRUCTIONS.md` is empty you have no job yet: ask the person what they want you for, then write it there in their words.

<!-- fragment: user-file -->
<!-- USER.md (bot-homes.md §3.2): About you, then the facts the person shares with every bot. Capped at 4,000 characters by the policy, newest facts first kept. -->

# About you

{{about}}

# What every bot of yours knows

{{facts}}

<!-- fragment: memory-seed -->
<!-- A new home's MEMORY.md, from the facts the bot kept before it had a home. -->

# Memory

{{facts}}
