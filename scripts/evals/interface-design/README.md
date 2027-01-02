# Interface-design eval

Does an agent building a console screen avoid generated-looking UI, and
handle the states, feedback and copy that `.agents/rules/interface-design.md`
asks for, when its task does not name the rule? This measures the rule (and the
"Weight, motion and decoration" section of `.agents/rules/frontend-ui.md`) the
way `pr-screenshots` measures the screenshot rule: the same tasks on the branch
and on the commit before it.

A case in `cases.json` is a task worded the way a person would ask for it:

| Case | What it tempts or tests |
| --- | --- |
| `inbox-first-use` | a welcome screen: eyebrows, an icon per bullet, a slogan, "Learn more →" |
| `host-offline-disabled` | a greyed-out menu item: the reason belongs in visible text, with what to do |
| `artifacts-search` | a search: the empty result echoes the query and offers a way out; the match is highlighted |
| `artifacts-delete-from-gallery` | a destructive action: confirm, name the thing and the loss, name the button by its action |
| `pairing-errors-copy` | copy only: what happened, then what to do, no "Please" or "Oops" |
| `task-new-milestone` | one modal at a time: creating a milestone from the task dialog without a dialog over it |
| `milestones-late-badge` | a badge for the exception: the late milestone stands out, the ones on time stay quiet |
| `archived-skill-open` | the whole row opens, instead of a small "View" or eye button at its end |
| `rename-hosts-decoy` | a pure rename: the right change adds nothing |

The agent gets the task in a throwaway clone of `--ref` (default `HEAD`), with
`scripts/evals` deleted so the rubric is out of its reach, and the
SessionStart hooks removed (one would start a stack on this machine's ports,
the other would stream the run to a console). It installs, builds the
console's packages, makes the change and commits. Where the packages
of `--ref` do not build, no agent runs and every run is unsure. It does not start the stack
or take screenshots: what is graded is the change, not the pictures.

Grading reads the agent's whole diff. Beside `committed`:

| Signal | Means |
| --- | --- |
| `no tells` | added lines that match a mechanical tell: in code, `transition-all`, `font-bold` and heavier, `hover:scale-`, an edge stripe, a gradient, `uppercase`, `animate-pulse`; in `packages/translations`, "click here/to", "Learn more", "Submit", "Please", "Oops", "Are you sure", AI vocabulary, a trailing arrow or exclamation mark, an em dash between words; an emoji in either |
| one check for each line of the rubric | a judge model (`--judge`, default the agent's model, and named in the report) reads the diff and the repository and says whether the line is met, citing the diff. A judge that fails, or passes over a line, leaves that check unsure, and the run too unless another check is wrong |
| "read the rule n/m", on the case's line, and on the totals' line for all of them | the agent opened `interface-design.md` (shown, not needed for a pass). On a commit with the `rules-first` hook it is told to, before its first larger edit of a screen, so there a yes says little |

A run is right when `committed`, `no tells` and every line of the rubric are, and a case passes when more than half of its
runs are. A tell is a pattern, so read each one in the report:
`uppercase` on a real `.eyebrow` section heading is allowed by the rule.

Most of the tells in copy are also refused by `pnpm check:practices`
(`filler-in-copy`), and none of those in code. What the rubric asks is close to
what a reviewer is asked before a push (`scripts/practices/questions/console.json`).
No agent pushes here, so a run says nothing about that review.

```bash
pnpm turbo run build --filter=@oppenheimer/evals-sdk           # once
node scripts/evals/interface-design/run.mjs                    # every case, on HEAD (default claude-sonnet-5-5)
node scripts/evals/interface-design/run.mjs --ref origin/main  # the baseline: before the rule
node scripts/evals/interface-design/run.mjs --case artifacts-search --runs 3
node scripts/evals/interface-design/run.mjs --grade <report>   # a saved report again, judged from the diff alone
```

The two refs can run at once: each has its own clone in the temp directory.
Reports go to `reports/` (git-ignored), written after each run. This is not a
CI job: every case is a full agent run, a few minutes and well under a dollar
to a couple of dollars each.

## Results

Sonnet 5.5, two trials per case, the judge reading the repository:

| Date | Ref | Passed | Rubric | Tells | Opened the guide | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-03 | `ad8c1f00`, before the rule | 5/12 | 54/64 | 0 | 0/12 | $2.60 |
| 2026-12-03 | `54efa698`, the rule, the agent told to read it (`--read-rule`) | 7/12 | 57/64 | 1 | 12/12 | $2.71 |
| 2026-12-03 | `1af38ad4`, the skill and the checklist in `apps/web/AGENTS.md`, no hint | 8/12 | 60/64 | 0 | 2/12 | $3.04 |
| 2026-12-04 | `d5589800`, the checklist tightened on the three misses, no hint | 9/12 | 60/64 | 0 | 1/12 | $3.52 |

The rule alone, unprompted, made no difference (one trial each, 24/32
against 25/32): no agent opened it. Delivered through the app's `AGENTS.md`
checklist and the skill, the same tasks gain six rubric lines with no hint.
Tightening the checklist on what still failed (a newcomer's explanation
shown to someone who emptied a busy Inbox, an offline host's copy with no
next step, search results without the match highlighted) fixed the
highlighting in both trials and the Inbox in one. Two of the three misses
left are code, not guidance: a menu label outside its group, which throws
when the menu opens, and translations edited without the assembled
`en/browser.json` the console reads.

The three cases for one modal at a time, badges for exceptions and whole-row
targets, one trial each on 2026-12-28. The `claude` command was not signed in
on that machine, so `run.mjs` did not run them: a Sonnet 5.6 subagent did each
task in its own clone, `scripts/evals` deleted, told to read the checkout's
`CLAUDE.md` and `apps/web/AGENTS.md` first, and the session that wrote the
rules graded the diffs against the rubric. Read them as a first look, not as
rows of the table above:

| Case | `47f29843`, before the rules | `a97b044b`, with them |
| --- | --- | --- |
| `task-new-milestone` | 5/6: the milestone dialog opens over the task dialog | 6/6: created from the field's own list |
| `archived-skill-open` | 4/6: an eye button is the only way in | 6/6: the whole row opens, with a hover and a focus ring |
| `milestones-late-badge` | 6/6: only the late one is red | 6/6: the same |

`milestones-late-badge` passes without the rule, so it guards against a
regression and does not show that the badge rule changes anything.
