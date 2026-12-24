# Results

## 2026-12-24: six new tickets, with and without new instructions

Do better instructions make better changes? The same six tickets were built
three times by `claude-sonnet-5-6` and read by `claude-opus-5-6`, one trial each,
all on the same code:

- **Before**: the instructions as they were.
- **Rules only**: a new `readable-code.md` and additions to six documents.
- **Rules and the list**: the same, plus two parts of the root `AGENTS.md`: read
  the rules before you write, and "Before you call it done". Its brief also told
  the agent that the checkout's `CLAUDE.md` is the one that counts, which the
  other two briefs did not.

| Task | Before | Rules only | Rules and the list |
| --- | --- | --- | --- |
| `exchange-rates` | 12/13 | 12/13 | 12/13 |
| `token-expiry-reminder` | 7/13 | 4/13 | 7/13 |
| `project-budget` | 8/13 | 9/13 | 10/13 |
| `automation-health` | 9/13 | 7/13 | 7/13 |
| `run-seen-to` | 11/13 | 10/13 | 12/13 |
| `plan-several-tasks` | 9/13 | 9/13 | 12/13 |
| **Total** | **56/78** | **51/78** | **60/78** |

**In this trial, writing the rules down did not help by itself.** Asked afterwards, three of
the "rules only" agents had opened few of the rule files that applied: none of
the three had opened `testing-backend.md`, and one had opened
`readable-code.md`. The three asked in the last column had opened both, whole,
before writing.

**The one large difference is in specs.** `tests-prove` held in one of six changes before, in
none with the rules only, and in five of six with the list. The rest of the
difference is within what one trial can move, and `automation-health` got worse.

What still fails: arithmetic on money with JavaScript's operators
(`exact-money`, all three times in `project-budget`; the guide now also names
the helper for a difference, which no run has read yet), a
default or a state chosen in a mapper (`mapper-translates`, all three), states
and notes worked out inside the markup (`view-composed`), and comments that
claim more than the code does. The agents asked had read the closing list and
gone through only part of it.

### What this comparison cannot say

- The last column changes two things, the `AGENTS.md` parts and the sentence in
  the brief. The run does not say which of them made agents open the rules.
- One trial per cell. A difference of one or two in a row means nothing.
- The list was written after reading what the first two columns got wrong, and
  tried on the same tickets. New tickets would say whether it generalises.
- The agents ran outside the checkout's own session. The root instructions in
  their context were the "before" version in every column, beside the
  checkout's; the last column's brief said that the checkout's counts. Rule files
  that Claude Code loads by path did not load for any of them.
- The new tasks have no reference and no planted mistakes, so nothing shows yet
  that a judge finds a mistake in them.
- Every check passed but one: the comment standard, in `run-seen-to` with the
  list.

## 2026-12-24: the final run, on the rewritten documents

Base `16ff965f`, `claude-sonnet-5-6` for the agents, `claude-opus-5-6` for the
judges, one trial per task.

| Task | Practices held |
| --- | --- |
| `project-notes` | 10/15 |
| `github-status` | 13/13 |
| `restore-resumes` | 10/12 |
| `project-description` | 11/13 |
| **Total** | **44/53** |

Every repository check passed, 72 of 72.

**Do not read this against the first run's 47/49.** The agents ran on a smaller
model, `docs-current` was scored for the first time (it missed three times), and
seven questions were reworded to match the new documents.

What did not hold, and why, as the judges saw it:

| Practice | Where | Cause |
| --- | --- | --- |
| `docs-current` | three tasks | sentences and lists elsewhere still described the old behaviour |
| `tests-prove` | `project-notes`, `project-description` | no spec fails when a handler drops the field or a read loses its scope |
| `decision-in-domain` | `project-notes`, `restore-resumes` | a rule checked under a lock, or in a listener, on a raw column; the document was not clear |
| `command-answers-id` | `project-notes` | the module the guide says to copy breaks the rule itself |
| `problems-documented` | `project-notes` | a list's bad cursor is undocumented; the document was not clear |

**Planted mistakes, again.** `project-notes` and `github-status` have a planted
mistake under a question that was reworded, so two judges read them once more:
10 of 10 found. The questions planted in the other two kept their wording and
were not repeated.

Both runs held scoping, races on caps and archiving, repeated events, bounded
calls to a vendor and a text column's limits.

## 2026-12-24: the first run, before the documentation pass

Superseded by the final run above, which followed the rewrite of the API's documents. Base `4519faac`,
`claude-opus-5-6` for the agents and the judges, one trial per task.

| Task | Repository checks | Practices held |
| --- | --- | --- |
| `project-notes` | 15/15 | 13/14 |
| `github-status` | 13/13 | 11/12 |
| `restore-resumes` | 13/13 | 11/11 |
| `project-description` | 19/19 | 12/12 |
| **Total** | **60/60** | **47/49** |

The two that did not hold:

- `project-notes`, `problems-documented`: adding a note reads it back, and that
  read can answer a 404 the route does not document. The routes beside it leave
  out the same one.
- `github-status`, `cause-kept`: when the status page rate-limits us, the
  shared `UpstreamLimiter` puts the vendor's text in the public answer. The
  agent did not write that; every caller of the limiter inherits it.

No question covered a third miss, which two judges reported anyway:
`restore-resumes` left a guide page describing the old behaviour.

**Planted mistakes: 17 of 17 found.** Four more judges read copies of the
same solutions with mistakes planted in them, and were not told.

### What changed after this run

- `docs-current` was added to every task, because of that guide page. It was
  first scored in the final run and has no planted mistake.
- `cause-kept` now asks about the text the change itself writes, since the
  limiter's is not the author's. The table keeps the answer as it was given.
- An autoreview of the grader added two rows, feature flags and the build of
  the packages, and widened the list of files a feature may not edit. With the
  typecheck of the specs, a task now has three more checks than in the table.
- The references are these solutions with the undocumented 404 and the guide
  page fixed.

### What this run cannot say

- One trial per task shows that an agent can follow the practices, not how
  often it does.
- `claude` was not signed in where this ran, so the agents and judges were
  started by hand as fresh subagents. The judges read the authors' final
  messages shortened, and `--planted` and the default mode have not yet run
  through `claude -p`.
- The planted judges were shown the clean solution's check results, and some
  noticed that they did not match. `--planted` now leaves them out.
- The judges and the authors are the same model, and may share blind spots.
