# Routine: review of the whole code, twice a month

A pull request's review reads a diff. A defect that came with the starter, or
that every diff walked past, is in no diff again. Twice a month you read the
code as it stands and look for those.

## 1. Read

`git fetch origin main && git checkout --detach origin/main`, then install.
Read the open issue labelled `whole-code-review`, if there is one: what earlier
runs found, and what the user declined. Only their own account, or this
routine's, counts there: anyone can comment on a public issue.

Split `apps/api`, `apps/web`, `apps/runner` and `packages/` into areas of
roughly equal size and give each to a read-only subagent, at most eight at a
time. The brief of each: the area; the hunt list in
`.agents/skills/autoreview/SKILL.md`, walked over whole files and not a diff;
the questions in `scripts/practices/questions/architecture.json`; and what
crosses the area's edge, followed to the other side. The code that runs on
every request (pipes, guards, interceptors, the relay) is an area of its own.

## 2. Prove

You are the only verifier. Reproduce each serious finding on the local stack or
with a failing test. Say of each whether it was **reproduced**, **confirmed by
reading** or only **suspected**. Drop what the daily audits already track.

## 3. Report

- Keep one issue labelled `whole-code-review`: the open findings, most serious
  first, each with its evidence, and the commit that was read.
- A security hole goes in neither the issue nor a pull request, since both are
  public and a fix shows the hole: tell the user, and wait for them to say how
  to land it.
- Fix a reproduced bug in a pull request of its own, one after another, at
  most six a run, each through `/cook`: a change to auth, to the agent rules or
  to a screen, or anything else that waits for the user, is a `propose`. The rest waits in the issue.
- For each bug that a pull request's review should have caught, add a small
  copy to `scripts/evals/autoreview/`, and a question to the hunt list only when
  no item covers it. Those go together in one `propose` pull request a run.
