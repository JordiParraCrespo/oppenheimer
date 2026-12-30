---
name: refactor
description: Plan, dispatch and reconcile Oppenheimer refactoring campaigns in Claude Code Cloud. Use for the refactor roadmap, next assignment, independent review or resuming prior sessions.
---

# Refactor

Operate from the repository root. Read [the campaign plan](references/plan.md) and [assignments](references/work.json). The plan includes deferred work. Only a defined, ready assignment can launch. One coordinator owns dispatch across machines. Each worker gets one bounded assignment and [the shared brief](references/brief.md). Keep session IDs and operational state outside Git.

## Design contract

Before dispatch or review, read the [decisions](references/decisions.md), relevant [design](references/design.md) sections and [acceptance criteria](references/acceptance-criteria.md). Check that all three exist at the assigned base. Use the same revision for the worker and independent reviewer. For work already in progress, supply a pinned design commit separately and record both revisions. Check the rendered preview for these instructions even when using a campaign-specific brief. Collect Design evidence before marking a PR ready. Keep historical feedback separate from accepted rules.

## Commands

Use `node .agents/skills/refactor/scripts/campaign.mjs` as the command prefix below.

- **status** or no argument runs `status`. Read the local receipts and query GitHub for matching open and merged PRs. Distinguish a submitted session, active work confirmed by Claude, a blocked session, a proposed change and a verified merge. A URL confirms creation only.
- **plan** shows the next wave, its evidence, dependencies and pending decisions. **next** recommends the first ready non-overlapping job and runs `preview REF-nnn`. Neither starts work.
- **run REF-nnn** dispatches that specific assignment after the checks below. For an explicit batch, dispatch sequentially up to 20 concurrent sessions. Pending reservations and uncertain launches count toward that limit. Do not start a batch from a request for advice or status.
- **review REF-nnn** inspects the PR against the brief using /autoreview. **verify REF-nnn** obtains a fresh independent verdict per /propose. Inspect the diff, specific acceptance evidence, actual head and CI report. Never infer approval from a review.
- **resume** reconciles receipts, outstanding decisions and PRs. Record verified merges using `merged REF-nnn NUMBER`. Continue monitoring the current wave and report ready jobs. Resume does not relaunch or imply approval to merge.
- **audit** runs the offline tests and remeasures the baseline in the plan. Report verified changes and gaps by owner.

## Before dispatch

1. Check root instructions, owner rules, the current `origin/api-arch-refactor` revision, open main-red issues, the assignment scope and related open PRs. Use `gh pr list --state all --search "REF-nnn in:title"` and inspect changed files for overlapping work even under a different title. Confirm active sessions with the original coordinator if the local ledger is absent. A new clone has no receipts.
2. Run `status` and `preview REF-nnn`. Check the prompt contains only the approved task, base and evidence. Verify Claude Code is signed in to the intended account with `claude auth status`. Use a trusted, up-to-date `api-arch-refactor` checkout. Before unattended launches, open Claude interactively there and resolve any folder trust prompt yourself. Check the Claude Code cloud settings preference. If the CLI needs a first-time settings choice, use an interactive terminal for the assigned launch with the previewed prompt, after reserving the job. Record its URL instead of dispatching it again. Never choose trust or settings sharing on someone else's behalf. The launcher uses the Linux util-linux script command to provide a terminal. On another platform preview the task and use the native interactive Claude Code CLI only with a coordinator reservation.
3. Run `launch REF-nnn` once. Provide the returned Claude URL. Each session works on its own branch and uses /propose against `api-arch-refactor`. Verify that base in GitHub before review. Use `origin/api-arch-refactor` for diffs, local CI and verification. Keep changes separate. A worker cannot dispatch more campaigns. No automatic merging.

For a manual reservation on the coordinator, run `reserve REF-nnn` instead of launch. The same lock, capacity, branch and dependency checks apply. The command records a pending receipt and prints the prompt. After the interactive launch, set the receipt status to submitted and add the returned Claude URL as its url field.

## Recovery

Receipts live in the refactor directory printed by status, shared by local worktrees. A pending or unknown receipt consumes a slot. Check Claude Code Cloud and GitHub before retrying. If a session exists, reconcile its URL and submitted state in that receipt. If a session definitively failed before creation or was closed without a merge, preserve its receipt under a dated alternate name after confirming no live work remains. For a stale dispatch.lock directory verify no dispatcher is running before removing the empty lock. Never clear another coordinator's work.

Only record a merge after inspecting the PR and verifying that it delivered this assignment. Keep deferred architecture changes in the plan until the coordinator writes a scoped assignment with dependencies, tests, rollback and the relevant decisions. Never rewrite a previously dispatched ID to mean something new.

Run `node --test .agents/skills/refactor/scripts/campaign.test.mjs` after changing the launcher. Use disposable fixtures with fake external commands. Do not launch real sessions for a test.

## Coordinating larger assignments

Group related changes by an observable outcome, with tests and documentation in the same assignment. A one-line import, one mock or one lint fix normally belongs with its other consumers. Twenty is the ceiling. Choose concurrency by independent ownership and prerequisite evidence.

Use a primary directory in `scope` and list other owned paths in `also`. A trailing slash denotes a directory, otherwise the path is an exact file. Include shared files such as a lockfile, checker ledger or architecture rule. The launcher reserves all these paths for the session, including uncertain launches. Use `after` for dependencies on merged evidence. Review the actual diff against the assigned paths before recording a merge.

When explicitly authorized to coordinate to completion, use recurring check-ins. Check the target, active sessions, receipts and open PRs first. Continue ready work on each check, communicate actionable findings to the existing workers, recheck CI and reviews on the current head and follow /steward. A worker never merges. Only a coordinator with user authorization may change a lane and merge into the integration branch. Keep a blocked owner on the queue while other work advances. Reconcile receipts before dispatching dependents. Stop scheduled checks after verifying the complete batch and reporting residual issues. The release to main remains separate.
