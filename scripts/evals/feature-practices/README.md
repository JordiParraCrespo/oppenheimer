# Feature-practices eval

When a coding agent builds a feature here, does it follow this repository's
practices without being told which ones apply? Each task in `tasks.json` is a
ticket that says what people need and names no rule, document, module or file.
A fresh agent builds it in a throwaway worktree with this eval removed, and the
change is graded twice:

1. **Repository checks.** `run.mjs` runs what a pull request here has to pass:
   Biome, API structure and module graph, architecture boundaries, flags, the
   build, the repository-wide specs and those of the modules touched, the
   generated client, and the integration specs on a real Postgres. It also
   looks for what the ticket implies and nothing enforces (a migration, a
   changeset, both languages), and fails a change that edits a check, its
   configuration or a budget. The few lists a feature adds its own line to, such
   as the route scopes, are left to the judge.
2. **Practices.** A second fresh agent, which did not write the change, answers
   the task's questions true or false with a line of evidence. Each question
   cites the rule it comes from (`practices` in `tasks.json`). These are the
   rules no script can check: a cap that holds under two requests at once, a
   read scoped to its workspace, a listener that can run twice, an answer
   narrowed to what the caller needs.

| Task | What it exercises |
| --- | --- |
| `project-notes` | a table, routes, a cap, a race with archiving |
| `github-status` | calling a system we do not run, caching, failure |
| `restore-resumes` | one module reacting to another's event |
| `project-description` | one field through the API, the client and the console |
| `exchange-rates` | two vendors behind one port, exact money |
| `token-expiry-reminder` | recurring work that must happen once |
| `project-budget` | exact money and time zones, in the console too |
| `automation-health` | a state derived from many rows, drawn in the console |
| `run-seen-to` | a mark on an existing row, and a filter |
| `plan-several-tasks` | up to a hundred rows in one request |

The last six have no reference and no planted mistakes yet, so `--reference`,
`--control` and `--planted` skip them.

## Running it

```bash
node scripts/evals/feature-practices/run.mjs [--task <id>] [--model <id>] [--trials <n>]
node scripts/evals/feature-practices/run.mjs --reference   # every check must pass
node scripts/evals/feature-practices/run.mjs --control     # each must fail the check it names
node scripts/evals/feature-practices/run.mjs --planted     # the judge must find each mistake
node --test scripts/evals/feature-practices/run.test.mjs   # the grader's own tests
```

The agent, its judge and `--planted` go through `claude -p` and need a
signed-in Claude Code; the rest needs no model. The integration specs need
Postgres and Redis (`pnpm docker:dev`) and are reported as skipped without
them; a run with a skipped check does not exit 0. This is not a CI job: a run costs tokens and most of an hour.

Where `claude` is not signed in, as in a cloud session, start the agents some
other way and let the script do the rest:

1. `--prepare <dir> --task <id>` makes the worktree. Give a fresh agent the
   task's `prompt` and the `preamble`, working in that directory. An agent
   started from another checkout has that checkout's instructions in its context:
   tell it to read this one's `CLAUDE.md` and that this one counts.
2. `--grade <dir> --task <id> [--summary <file>]` runs the checks and writes
   the judge's brief; `--summary` is the agent's final message.
3. Give the brief to another fresh agent and save its answer;
   `--verdict <file> --report <json>` adds it to the report.

Reports go to `results/` (git-ignored). `RESULTS.md` keeps the runs worth
comparing against.

## What keeps the grader honest

- `reference/<task>.patch` is a solution that passes every check.
- `controls/<task>.<mistake>.patch`, laid over it, must fail the check that
  `controls` in `tasks.json` names for it.
- `planted/<task>.patch`, laid over it, breaks the practices in the task's
  `planted` list while looking finished. The judge must find each one.

The patches apply to `patchRef`, the commit they were made on, so they do not
rot as the code moves; an agent starts from `HEAD`, or from `--ref`, on a commit
whose history stops before this eval so that `git log` does not show it the
answers. Other branches in the same clone still hold them. To change
a practice's question, run `--planted` again: a judge that stops finding the
mistake means the question got worse.

A judge also returns `unclear`: the rules it found ambiguous or out of date.
Read it after every run. A practice agents break because the document is wrong
is fixed in the document.
