---
name: cook
description: Take a task, pick its lane (go, propose or research) and run that skill, so the user does not have to choose. States the lane and why before any work, defaults to propose when unsure. Use it at the start of every task that will change the repository or open a pull request, whether or not the user typed /cook; skip it only when the user named a lane themselves (/go, /propose, /research) or only asked a question.
argument-hint: "[the task]"
---

# Cook

The router over the three lanes in `.agents/skills/steward/SKILL.md`,
"Merging". It picks one and runs that skill; it adds no steps of its own, but
for what the hooks do where none runs.

## 1. Pick the lane

Read the task, the conversation and, when it names one, the code or pull
request it points at. Then:

| The task is | Lane |
| --- | --- |
| behavior that worked, or was meant to, and is broken now | `go` |
| any change to what a screen shows, a bug fix included | `propose` |
| new or changed behavior, an endpoint, anything else in `steward`, "What waits for the user" | `propose` |
| a refactor, a test, a tool, an update of a dependency: nothing a person notices | `go` |
| a question to answer, an option to evaluate, a proof of concept | `research` |
| anything else, or two of these at once | `propose` |

`go` merges without asking the user, so it needs a clear bug, something a
user or a test can see failing, or work whose sameness a test can show. When in doubt, `propose`: the cost of a
wrong `propose` is a wait, the cost of a wrong `go` is an unreviewed
merge.

## 2. Say it

Before any work, one line: the lane and why, as in
"Lane: `go`, the session chat jumps on open since #605." the user can
override it at any point ("make it a proposal"); switch lanes and say so.

## 3. Run it

Open a todo list with the chosen skill's steps copied in, in order, then
follow that skill (`go`, `propose` or `research`) as if it had been invoked
with this task. A step you skip stays in the list with its reason.

No hook runs in a session that began outside this checkout, as a thread of a
cloud project does. There the list also holds what the hooks would do, each
command in the root of the checkout:

- first `pnpm install --frozen-lockfile`, and `scripts/stack/cloud-warmup.sh`
  for the stack;
- before the first edit in each area, `node .agents/hooks/rules-first.mjs --for
  <path>…` with the files you are about to touch, and each document that it
  names, opened whole;
- with each commit and push, what the git guard refuses: no `git add -A`,
  `git add .` or `git add` of an env file, no `git reset --hard` or
  `git branch -D`, no push to `main`, none with force and none that deletes a
  branch;
- at the end the four steps of "Before you call it done" in the root
  `AGENTS.md`.

A lane can still change on the way: `go` turns into `propose` on its own
terms, and `research` stops when its proof of concept needs product code.

## 4. Recap

When the task ends (the lane's last step is done, or the work stops),
the last message is the `recap` skill, in place of the lane's own "tell
the user" message.
