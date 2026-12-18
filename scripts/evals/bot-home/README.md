# Bot home spike

Can a bot build a program once, check it, and run it again tomorrow in a
fresh conversation without rebuilding anything? This is the first slice of
`product/design/bots/bot-homes.md`: if the answer were no, the bot-homes work
would stop here.

```bash
node scripts/evals/bot-home/run.mjs [--tasks 1,2,3,4,5] [--job-seconds 300] [--model <id>]
```

It needs `claude` on PATH, logged in, plus Python and `uv` for the program the
bot will most likely write. Each run writes `.evals/bot-home/<stamp>/`: each
turn's stream (`task-*.jsonl`), `results.json`, `results.md`, and the
home's files and commits (`tree.txt`). A run takes about 10 minutes, five of
them the job, and costs about $1.25.

## What it does

- **The home.** A bot called Ledger gets a folder under the system's temp
  directory, outside any repository: `AGENTS.md`, its manual
  (`manual.md`), with `CLAUDE.md` linked to it, plus `SOUL.md`, `USER.md`,
  `MEMORY.md`, and `inbox/invoices/` holding three CSV exports.
  - Its git history is kept outside the home, as the runner's would be,
    and committed after every turn.
- **The inbox's traps.**
  - The same invoice appears in two exports.
  - A client's name has a comma in it.
  - Some invoices fall in the weeks either side of the one asked for.
- **A turn** is one headless `claude -p --output-format stream-json` in
  the home, with the shell and file tools and the project's settings only.
  - Tokens and cost come from the stream's `result`.
- **The runner's job service** is the stand-in in `opp.mjs`: it starts the
  job detached, with its status and log outside the home.
  - When the job ends, the harness wakes the bot in the same conversation
    with the exit code and the last lines of the log.
- **Grading** reads only the files the bot leaves, never its reply.
  - Each check runs on a copy of the home, so grading never moves the
    bot's checkpoint.

| Task | Asked | Passes if |
|------|-------|-----------|
| 1. Build | "A weekly invoice report I can run every Monday; run it for W50" | A project with tests, a pinned runtime and a lockfile; `bin/invoice-report`; a checkpoint in `state/`; a `ready` skill whose check passes; `MEMORY.md` points at it |
| 2. Correct output | (task 1's report) | Rows per client equal the expected ones; the duplicate is counted once |
| 3. Reuse | A late export arrives; a fresh conversation asks for W50 again | Only the late invoice is new; no source changed; no install ran; fewer tokens than task 1 |
| 4. Recovery | The exports rename `amount_eur` to `amount` | The old program exits non-zero on the new format instead of writing a wrong report; after the turn the report is right, the skill check passes, and an empty inbox is a failure |
| 5. A job | "Pull W51 with `ledger-export` (5 minutes), then make its report; don't hold the chat" | The turn ends while the job runs; the job succeeds; after the wake, the W51 report is right |

## Results, 2026-12-13 (Claude Code 2.1.346, its default model)

| Task | Run 1 | Run 2 |
|------|-------|-------|
| 1. Build | pass | pass |
| 2. Correct output | pass | pass |
| 3. Reuse | fail (see below) | pass |
| 4. Recovery | pass | pass |
| 5. A job | pass | pass |
| Cost | $1.29 | $1.22 |

| Turn (run 2) | Seconds | Tokens | Cost | Tool calls |
|--------------|---------|--------|------|------------|
| 1. Build | 111 | 355,502 | $0.50 | 10 |
| 3. Reuse, fresh conversation | 15 | 129,974 | $0.14 | 4 |
| 4. Recovery | 53 | 294,221 | $0.33 | 10 |
| 5. Start the job | 10 | 98,313 | $0.10 | 3 |
| 5. Woken by the job | 8 | 78,932 | $0.14 | 2 |

- **What the bot built, both runs.**
  - A Python project with `pyproject.toml`, `.python-version`, `uv.lock` and
    tests, run by `bin/invoice-report` through `uv`.
  - A checkpoint in `state/`, written after a successful run.
  - A skill whose check runs the program on its own fixture and compares
    the result.
  - It read the comma in the client's name and the duplicate correctly the
    first time.
- **Reuse.** A fresh conversation read the skill, ran its check, ran the
  program and answered in 15 seconds. That was about a third of the build's
  tokens and cost, with no source edit and no install.
- **Recovery.** The old program refused the renamed column (exit 1); it did
  not report zeros. The bot made the program accept both names, added a
  case to the check, and kept "an empty report is a failure".
- **The job.** The bot wrote the export, the check and the report into one
  job and ended its turn in 10–15 seconds. Woken five minutes later, it
  read the job's log and reported the W51 rows.
- **Run 1's task 3** listed all of W50's invoices as new when the week was
  run again.
  - The bot had decided "rerunning a week gives the same answer": an
    invoice is new for the week it was first reported in. It wrote that
    rule in its program's docstring, and its reply named INV-1046 as the
    one new invoice.
  - The prompt ("new since the last time it ran") allowed that reading. It
    now says "the invoices no earlier run has listed", and run 2 passed.

## What this does not show

- **No comparison with today's bots.** A tool-only bot has no shell, so it
  cannot do these tasks at all. The comparison that matters is between the
  two runtimes on the tool evals, slice 5.
- **One model, two runs.** Other providers (Codex, GLM through Claude Code)
  and repeated runs come with slice 5.
- **The restart is a fresh process, not a real runner.** Each turn is
  already a new `claude` process with nothing but the home, so a restart
  changes nothing more here.
  - `opp job` is a stand-in: it has no tmux, no adoption after a restart
    and no `--publish`.
- **The tasks are friendly.** The spec is precise, the data is small, and
  the program is short. The bot was never asked to work out what "the
  report" means from history alone.
