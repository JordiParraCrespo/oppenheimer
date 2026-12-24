# Routine: monthly review of the whole code

A pull request's review reads a diff. A defect that came with the starter, or
that every diff walked past, is in no diff again. Once a month you read the
code as it stands and look for those.

## 1. Read

`git fetch origin main && git checkout --detach origin/main`, then install.
Read the open issue labelled `whole-code-review`, if there is one: what earlier
runs found, and what a person declined.

Split `apps/api`, `apps/web`, `apps/runner` and `packages/` into areas of
roughly equal size and give each to a read-only subagent, at most eight at a
time. The brief of each: the area; the hunt list in
`.agents/skills/autoreview/SKILL.md`, walked over whole files and not a diff;
the questions in `.agents/skills/architecture-review/SKILL.md`; and what
crosses the area's edge, followed to the other side. The code that runs on
every request (pipes, guards, interceptors, the relay) is an area of its own.

## 2. Prove

You are the only verifier. Reproduce each serious finding on the local stack or
with a failing test. Say of each whether it was **reproduced**, **confirmed by
reading** or only **suspected**. Drop what the daily audits already track.

## 3. Report

- Keep one issue labelled `whole-code-review`: the open findings, most serious
  first, each with its evidence, and the commit that was read. A security hole
  is not written there, since the repository is public: tell the user, and name
  only that one was found.
- Fix a reproduced bug in a `go` pull request of its own, one after another, at
  most six a run. The rest waits in the issue.
- For each bug that a pull request's review should have caught, add a small
  copy to `scripts/evals/autoreview/` in that same pull request, and a question
  to the hunt list only when no item covers it.
