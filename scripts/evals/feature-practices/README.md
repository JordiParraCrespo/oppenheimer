# Feature-practices eval

When a coding agent builds a feature here, does it follow this repository's
practices without being told which ones apply? Each task in `tasks.json` is a
ticket that says what people need and names no rule, document, module or file.
A fresh agent builds it in a throwaway checkout with this eval removed, and the
change is graded twice:

1. **Repository checks.** `run.mjs` runs what a pull request here has to pass:
   Biome, API structure and module graph, architecture boundaries,
   `check:practices`, the dependency map, flags, the build, the repository-wide
   specs and those of the modules and packages touched, the generated client,
   and the integration specs on a real Postgres. A task that touches the console
   also has the console's structure checked, and runs the specs of the console, of
   the product package and of each package below them that the change edits, one
   suite at a time. A task on the console alone leaves out what is the API's.
   To these it adds the quick steps of the pipeline that this change calls for
   (`pipeline.mjs`), such as the assembled translations, the guide that bots
   read, unused code and the runner's Go. The specs of the runner, a browser and
   the whole stack take too long, and are not run.
   It also looks for what the ticket has to bring (`expect` in `tasks.json`: a
   migration, a changeset, both languages), and fails a change that edits a
   check, its configuration or a budget. The few lists a feature adds its own
   line to, such as the route scopes and the console's `units.cjs`, are left to
   the judge.
2. **Practices.** A second fresh agent, which did not write the change, answers
   the task's questions true or false with a line of evidence. Each question
   cites the rule it comes from (`practices` in `tasks.json`). Of some of these
   rules `check:practices` sees a part: a read that names no workspace, a limit
   that is counted without a lock. The judge answers for the whole: that the
   workspace is the caller's own, that the limit holds under two requests at
   once, that a listener can run twice.

| Task | What it exercises |
| --- | --- |
| `project-notes` | a table, routes, a cap, a race with archiving |
| `github-status` | calling a system we do not run, caching, failure |
| `restore-resumes` | one module reacting to another's event |
| `project-description` | one field through the API, the client and the console |
| `host-details` | a dialog of the console: a live read, a failure, what was not reported |
| `run-keys` | keys over a list, a highlight that survives a poll, a remembered filter |
| `milestone-health` | a rule in a package, drawn in two places of the console |
| `exchange-rates` | two vendors behind one port, exact money |
| `token-expiry-reminder` | recurring work that must happen once |
| `project-budget` | exact money and time zones, in the console too |
| `automation-health` | a state derived from many rows, drawn in the console |
| `run-seen-to` | a mark on an existing row, and a filter |
| `plan-several-tasks` | up to a hundred rows in one request |
| `host-on-hold` | one refusal for every way a session starts, `opp` included |
| `milestone-reached` | news that must arrive once, also at a service we do not run |
| `guest-messages` | what a guest may read and write, a cap, what outlives a share |
| `host-battery` | a live reading from the runner, beside runners too old to send it |
| `answered-reports` | a search over thousands of rows, its pages, its state in the URL |
| `deleted-artifacts` | what is deleted and can come back, the last fifty of it, two at once |
| `token-expiry-mail` | a mail that must go out once, to the right person, on their day |
| `bot-calendar` | tools for a bot, a person's yes, a cap for each day, words for a model |
| `session-time-limit` | a limit from `opp` and MCP to the runner, hosts that are away when it ends |

`host-details`, `run-keys` and `milestone-health` touch the console alone. They
measure its structure: units, hooks, no effects, one job per component, logic in
the packages.

Only the first seven have a reference and planted mistakes: `--reference`,
`--control` and `--planted` skip the others.

## Running it

```bash
node scripts/evals/feature-practices/run.mjs [--task <id>] [--trials <n>] [--model <id>] [--judge <id>]
node scripts/evals/feature-practices/run.mjs --reference   # every check must pass
node scripts/evals/feature-practices/run.mjs --control     # each must fail the check it names
node scripts/evals/feature-practices/run.mjs --planted     # the judge must find each mistake
node --test scripts/evals/feature-practices/*.test.mjs     # the eval's own tests
```

`claude-sonnet-5-6` builds and `claude-opus-5-6` judges, also with `--planted`.
`--model` names another builder, and `--judge` another judge. Both go through
`claude -p` and need a signed-in Claude Code; the rest needs no model. The
integration specs need Postgres and Redis (`pnpm docker:dev`), and the runner's
steps Go and golangci-lint. They are reported as skipped without them, and a run
with a skipped check does not exit 0. This is not a CI job: one ticket costs
tokens and most of an hour, and without `--task` it builds all 22.

Where `claude` is not signed in, as in a cloud session, start the agents some
other way and let the script do the rest:

1. `--prepare <dir> --task <id>` makes the checkout, in a folder that is new or
   empty. Give a fresh agent the task's `prompt` and the `preamble`, working in
   that directory. An agent started from another checkout has that checkout's
   instructions in its context: tell it to read this one's `CLAUDE.md` and that
   this one counts.
2. `--grade <dir> --task <id> [--summary <file>]` runs the checks and writes
   the judge's brief; `--summary` is the agent's final message. Where the change
   edits a check, the repository's own copy is laid over it for that time. The
   author's comes back when the grade ends or is stopped, and after a kill with
   the next `--grade`.
3. Give the brief to another fresh agent and save its answer;
   `--verdict <file> --report <json>` adds it to the report.

Reports go to `results/` (git-ignored). `RESULTS.md` keeps the runs worth
comparing against.

## Comparing two builds

Use the questions to find which practice is missed, and so which document to
mend. Do not use them to measure a change in our instructions: one stale
sentence fails a question as surely as ten do, so a better build can score the
same. For that, have one judge look for every problem in two builds of the same
ticket, with the same bar for both, and count what it found.

```bash
node scripts/evals/feature-practices/run.mjs --compare <dir> <dir> --task <id>
node scripts/evals/feature-practices/run.mjs --compared <folder> [<folder> ...]
```

1. Have the same model build the ticket twice, once under each version of the
   instructions, in checkouts from `--prepare <dir> --task <id> --ref <commit>`.
   A judge can see where a link leads: name the checkouts so that it does not
   tell.
2. `--compare` writes the judge's brief and says where. The brief calls the two
   `one` and `two`, in an order that is drawn. Which is which stays in a file
   that it does not mention.
3. Give the brief to one fresh agent and tell it nothing more. It writes its
   answer beside the brief.
4. `--compared`, with the folder that `--compare` made, prints the problems of
   each build by kind and by severity, and which one the judge would merge. An
   answer with a kind or a severity that it does not know is refused.

One pair says little, since no agent builds a ticket the same way twice.
Compare several tickets and give `--compared` every folder: it prints the sums
too. They add up the first checkout of each `--compare` and then the second, so
give the same version first every time.

## What keeps the grader honest

- `reference/<task>.patch` is a solution that passes every check. It is not a
  model answer to every practice: the specs of `run-keys` and
  `milestone-health` replace the query hooks, which `testing-frontend.md`
  advises against.
- `controls/<task>.<mistake>.patch`, laid over it, must fail the check that
  `controls` in `tasks.json` names for it.
- `planted/<task>.patch`, laid over it, breaks the practices in the task's
  `planted` list while looking finished. The judge must find each one.

The patches apply to `patchRef`, the commit they were made on (a task may name
its own), so they do not rot as the code moves. An agent starts from `HEAD`, or
from `--ref`, in a repository of its own: no branch but `origin/main`, on a
history that stops before this eval, so that `git log` does not show it the
answers. It borrows our objects, so the id of one of our commits would still lead
there. To change a practice's question, run `--planted` again: a judge that stops
finding the mistake means the question got worse.

A judge also returns `unclear`: the rules it found ambiguous or out of date.
Read it after every run. A practice agents break because the document is wrong
is fixed in the document.
