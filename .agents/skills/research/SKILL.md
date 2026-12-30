---
name: research
description: Research a question, write it up as a product note, optionally with a proof of concept, and merge it as soon as its own checks pass. Labels the pull request `research`. Use only when the user invokes /research.
disable-model-invocation: true
argument-hint: "[the question]"
---

# Research

Research is cheap to merge and slow to wait on, so it does not wait. The
merge protocol is `.agents/skills/steward/SKILL.md`, "Merging"; this skill
is the `research` lane.

## 1. Do it

- Answer the question with evidence: sources read, code read, things run.
  Say which claims are measured, which inferred.
- Write the note where `product/README.md` says research goes, and follow
  its rules for a note (a decision adds a line to `product/decisions.md`).
- A proof of concept keeps its code in `product/research/spikes/<topic>/`,
  beside the notes and outside the workspace. Code that has to land
  in `apps/` or `packages/` to work is a feature: say so and stop; the user
  can `/propose` it.

## 2. Merge it

- Commit, run `pnpm ci:local`, push on green, and open the pull request
  ready, with the `research` label and the report. A note that
  changes a decision is reviewed first (`/practice-review`).
- Merge it yourself as soon as it is green, as `go` step 4 merges,
  without its verdict.
  A note needs no verifier and no wait: nothing in it ships to users. One that
  carries code (a proof of concept) first waits for `autoreview` and Codex
  (`steward`, "No merge without a finished review"). Review comments that
  arrive later are answered in a follow-up pull request.
- Tell the user: the link, the answer in a few lines, and what it recommends
  doing next.
