# Evidence for an API refactor

Before editing, identify applicable [decisions](decisions.md), the affected [design](design.md) sections and the actual baseline. Use the same criteria in an independent review. Apply rows by subject even for future assignments.

| Work | Decisions | Evidence to bring to review |
| --- | --- | --- |
| REF-061 provider responses | D2, D4 | Compare response fixtures and failure codes, including missing and differently cased IDs. Show mapper inputs and every exception removed. |
| REF-062 pages | D3, D4 | Account for all 22 routes from the inventory. Traverse tied keys, empty and final pages, invalid cursors and scoped data. Check query bounds and consumer behavior on partial failure. Distinguish a bounded response from a bounded read. |
| REF-063 bot SDK | D1, D7 | Run a standalone host and the Nest adapter against matching ordered events, cancellation, tool failures and budget cases. Check dependencies and report evals. |
| REF-064 guide | D1–D9 | Reconcile the original 38 exceptions against the integrated tree and executable checks. Verify contributor examples and residual debt after the other changes land. |
| REF-065 time | D5 | Exercise fixed clocks, exact expiration, precision and DST crossings. Check client imports and backend error compatibility. |
| REF-066 arithmetic | D6 | Trace inputs, storage and outputs. Cover values beyond safe integers, tiny amounts, currency mismatch, negative ties and zero division. List numeric bridges and their rollout plan. |
| REF-067 Zod | D4 | Compare omission, null, defaults, transforms, unknown keys and error paths before and after. Diff OpenAPI and compile consumers. |
| REF-068 mocks | D9 | Inventory remaining unsafe casts. Demonstrate isolated state, rejection of unexpected calls and retained assertions. |
| REF-069 errors | D8 | Compare status, code, cause and public payload for known and unknown failures. Check catalog coverage. |
| REF-070 logs | D8 | Capture success and failure records. Check stable event names, bounded fields, redaction and duplicate reporting. |
| REF-071 cache | D5, D8 | Exercise TTL units, concurrent misses, invalidation while loading, tenant separation, outages and shutdown. |
| REF-072 HTTP | D8 | Exercise cancellation, timeout, retries, provider errors and response decoding. Check non-idempotent operations are never replayed unintentionally. |
| REF-073 database | D3 | Compare SQL counts and plans on representative fixtures. Exercise duplicate inserts, partial failure, rollback, event order and replay. |
| REF-074 cleanup | D4, D9 | Show before and after counts with unchanged budgets. Check runtime discovery, public exports and generated entry points. |
| REF-075 boundaries | D1, D9 | Distinguish type edges from runtime imports. Check the graph, Nest startup, event delivery and transaction boundaries. |

## PR and review record

Include a **Design evidence** section. Record the design revision, assignment, decision IDs and design sections. For each applicable criterion give the baseline, test or measurement, observed result and remaining gap. Mark unrelated checks as inapplicable with a reason. Separate deferred targets from regressions. For example, a legacy numeric field can remain compatible while exact wire delivery stays open.

An independent reviewer checks the actual diff and consumers at the stated head. Report each finding with severity, file and line, triggering input, expected and actual behavior and a regression test. Record checks skipped and why. Give a separate verification verdict with evidence for each head. Missing evidence stays unverified. A change to the head requires another check. Reconcile overlapping edits against the latest integration branch and repeat affected tests and local CI before merging. Never treat a completed workflow as proof of acceptance.
