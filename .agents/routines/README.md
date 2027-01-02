# Routines

Prompts that a scheduled Claude Code routine runs, versioned here so a change
goes through review like code does. The routine's own prompt (set in
claude.ai → Routines) only points at the file here, so editing the file is how
you change what the routine does.

| Routine | Runs | Prompt | What it does |
| --- | --- | --- | --- |
| Hexagon audit | Daily | [`hexagon-audit.md`](hexagon-audit.md) | Audits every `apps/api` module against its Domain-Driven Hexagon contract on every run. Keeps one `hexagon-audit` issue current and opens a small fix PR for the blocking findings it is sure about. |
| Frontend audit | Daily | `/frontend-audit routine` ([the skill](../skills/frontend-audit/SKILL.md), "Routine mode") | Audits `apps/web` and `packages/frontend/*` against the frontend rules, the re-renders the React Compiler does not prevent included. Keeps one `frontend-audit` issue current and one `frontend-audit/fix-<date>` PR for the findings it is safe to fix, and answers that PR's review comments on every run. |
| Backend review | Weekly | [`backend-review.md`](backend-review.md) | Measures where pull requests lose time (CI rows, unit-test overhead, clash commits) and reviews the critical path, security coverage, backend structure and the harness. Keeps one `backend-review` issue current and opens one pull request per confirmed finding it can fix, one after another, at most six a run. |
| Whole code review | Twice a month, on the 1st and the 15th | [`whole-code-review.md`](whole-code-review.md) | Reads all the code, not a diff, for the bugs that reviews of pull requests walked past. Keeps one `whole-code-review` issue current, fixes what it reproduced, at most six pull requests a run, and adds each miss to the autoreview eval. |
| Grok Bot watch | Daily | [`grok-bot-watch.md`](grok-bot-watch.md) | Checks whether xAI's Grok Bot has a new version or changed docs. When it has, reads it statically the way `product/research/lessons-from-grok-bot.md` §9 read 0.78.1, adds the read to that note in a `research` pull request, and opens at most two `propose` pull requests for the small changes it shows our bots should make. Keeps one `grok-bot-watch` issue with the last version read and the docs' hashes. Does nothing when nothing changed. |
| CI improvement | Daily | [`ci-improvement.md`](ci-improvement.md) | Measures the scheduled CI runs on `main` and the `## Local CI` reports of merged pull requests, then proposes the one improvement most worth having, with its numbers before and after. Keeps one `ci-improvement` issue current and at most one open pull request, which waits for the user. |
| Sentry errors | Daily | [`sentry-errors.md`](sentry-errors.md) | Reads the errors the API and the console reported to Sentry, reproduces each one that is ours, and opens one pull request per cause with the fix, at most three open at a time, and merges it through the `go` lane once a fresh agent verifies it. Keeps one `sentry-errors` issue with every open error and what became of it. Needs the Sentry connector; says so and stops when it is missing. |
| Main red | Every four hours, 90 minutes after each scheduled CI run | [`main-red.md`](main-red.md) | Follows the `cron` in `.github/workflows/ci.yml`. Owns the `main-red` issue that run opens: reproduces the failure with `pnpm ci:local --all`, opens the pull request that fixes the root cause, and merges it itself when the fix is obvious, or is a proven one to a flaky test (its step 4 lists the cases), so a red `main` does not wait for a person. Does nothing when `main` is green. |

Each routine writes to one GitHub issue. The schedule lives with the routine in claude.ai →
Routines, not here. No audit issue on GitHub means the
routine's run could not write, not that the code is clean: open the run's
session from claude.ai → Routines and read why. Create a routine from
claude.ai → Routines with this repository attached: one created through a
session's API call carries neither the repository nor the GitHub tools, and
fires into a session that can do nothing. A routine reaches GitHub with
whichever tool its session has, the GitHub MCP tools or `gh api`, so the
prompts name what to read or do on GitHub, never a tool, and a run stops for
want of GitHub only when neither works.

Each audit has evals. The hexagon audit's are under `evals/<routine>/`; the
frontend audit's are `scripts/evals/frontend-audit/`, whose `validate.mjs` proves
the fixtures still typecheck against the current code without an agent. Run
them when you change the prompt, or the rules it enforces, and after a
refactor that moves the code the fixtures anchor on:
`plant.mjs` fails loudly when an anchor is gone, and `validate.mjs` when a
fixture no longer compiles.

## Sending a problem to the Inbox

A routine that needs a person's call sends a report to Oppenheimer's Inbox
with the pictures that show it, and reads the answer at the start of its
next run (the commands are in
`apps/docs/docs/guide/inbox.md`). It needs two things in its cloud
environment, set by the owner: the deployment's host in the allowed domains,
and an API token with `inbox-reports:read` and `inbox-reports:write`, pinned
to the workspace (`opp tokens create` does), saved
as a network secret for that host, never written into a prompt or this
repository. A routine without them keeps writing to its GitHub issue.

A report is for what only a person can decide, one question each, with the
routine's own pick in the body. What the routine can settle itself it
settles; what it found and fixed goes in its pull request.
