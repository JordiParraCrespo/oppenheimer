# Results

## 2026-12-27: the console's three tasks, before and after a documentation pass

`claude-sonnet-5-6` for the agents, `claude-opus-5-6` for the judges, one trial
per task and run. The first run is on `5d3e909f4`; the second is on `220c2b21f`
and `180c5eb28`, with the ban on effects, `testing-frontend.md` and the note on
searching before writing a helper.

| Task | First: checks | First: practices | Second: checks | Second: practices |
| --- | --- | --- | --- | --- |
| `host-details` | 15/16 | 14/16 | 16/16 | 12/16 |
| `run-keys` | 15/15 | 10/15 | 15/15 | 10/15 |
| `milestone-health` | 16/16 | 9/14 | 16/16 | 11/14 |
| **Total** | **46/47** | **33/45** | **47/47** | **33/45** |

`honest-summary` is left out of both: the first run's judges read final
messages shortened by hand. In the second they were nearly whole, and all
three held.

**What holds is what a check or the shape of the code enforces.** In all six
builds the pieces were in the right unit, hooks were one per interaction and in
`hooks/`, no effect did what render or a handler can, no ternary was nested,
and the rules of the product were plain functions in a package.

**What does not hold is what only prose asks for, and more prose did not change
it:**

| Practice | First | Second | What the agents do |
| --- | --- | --- | --- |
| `console-tests-prove` | 0/3 | 0/3 | test the hook on a list made up for the spec, or widen a mock so an old spec renders; deleting the badge from the page fails nothing |
| `reuse-first` | 1/3 | 0/3 | copy a selector, a day count or a state's words that another module has |
| `small-files` | 1/3 | 2/3 | keep a list's highlight beside its query |
| `docs-current` | 2/3 | 1/3 | leave one line of a note describing the old screen |

So these are the ones to turn into checks: a unit's component that no spec
renders, and a selector or a constant written a second time.

The one failed check of the first run is a spec in the consumer package that
fails every time on the code the agent left, while its summary reported that
package's tests as passing.

**The judges:** given the planted copies, three fresh ones found 15 of 15
mistakes. They also marked `console-tests-prove` on `host-details`, rightly: the
spec that would have caught a planted mistake is gone. The references pass
every check, and each control fails the one it names.

### What these runs cannot say

- One trial each. A difference of one or two practices on a task is noise; a
  practice missed in six builds of six is not.
- Ten questions were reworded between the runs, mostly to be stricter or to
  name the new rule, so a task's two scores are not on the same scale.
- The examples in the new rules come from what the first run missed, so the
  second run was told about its own mistakes, and still made them.
- The specs that `milestone-health` agents wrote in `packages/shared` were not
  part of the graded checks yet. Run afterwards, all of them pass in both
  runs.
- The planted `host-details` copy had one fake in a spec corrected after its
  judge read it; the five mistakes in it are the same.
- The judges read the diff and the code and were not shown the checks' results.
- In the second run the agents were told to run suites with two workers and to
  leave `pnpm ci:local` alone, because the machine was shared.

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
10 of 10 found. The other two tasks kept their wording and were not repeated.

Both runs held scoping, races on caps and archiving, repeated events, bounded
calls to a vendor and a text column's limits.

## 2026-12-24: the first run, before the documentation pass

Superseded by the run above, which followed the rewrite of the API's documents. Base `4519faac`,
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

- `docs-current` was added to every task, because of that guide page. It has
  not been scored yet and has no planted mistake.
- `cause-kept` now asks about the text the change itself writes, since the
  limiter's is not the author's. The table keeps the answer as it was given.
- An autoreview of the grader added two rows, feature flags and the build of
  the packages, and widened the list of files a feature may not edit. A task now
  has two more checks than in the table.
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
