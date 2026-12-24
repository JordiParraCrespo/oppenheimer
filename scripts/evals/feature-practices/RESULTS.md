# Results

## 2026-12-24: the first run, before the documentation pass

**Provisional.** The API's documents are being rewritten after this run; the
numbers to keep are those of the run that follows it. Base `4519faac`,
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
