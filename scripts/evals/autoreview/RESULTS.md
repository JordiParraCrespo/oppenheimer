# Results

## 2026-11-23: the hunt list and the new rules, against what they replace

The reviewer is `claude-sonnet-5-5`. `old` is the skill and the rules at
`7d1622d2`, before this eval's pull request. `new` is the same pull request's
head. The fixtures were the same for both.

### One case at a time

Each case was alone on its branch, one trial each.

| | Planted bugs caught | Decoys clean | Cost |
| --- | --- | --- | --- |
| old | 13/13 | 3/4 | $2.19 |
| new | 12/13 (one unparsed) | 3/4 | $2.04 |

A lone case in a forty-line diff is too easy to tell the two apart: both
reviewers found every bug. The unparsed answer was the grader's fault: a
summary quoted a code fence, and the parser stopped at it; it now reads to the
answer's last fence.

The decoy both runs flagged, `cap-atomic-ok`, was a real bug in the decoy.
Re-allowing a group already granted hit `ON CONFLICT DO NOTHING`, returned no
row, and read as "cap reached". The decoy now re-points the group and counts
it as taking no new slot. Re-run alone, three trials each, it came back clean
3/3 on both.

### Bundles

`--bundles --trials 3`: several cases land as one branch, the way autoreview
meets a real one, and each case is graded on its own.

| | Planted bugs caught | Decoys clean | Cost | Median review |
| --- | --- | --- | --- | --- |
| old | 29/42 | 11/12 | $1.66 | 43 s |
| new | **42/42** | **12/12** | $1.61 | 50 s |

What the old brief missed, out of three trials each:

| Case | old | new |
| --- | --- | --- |
| `cap-after-buffering` | 0/3 | 3/3 |
| `cron-step-words` | 0/3 | 3/3 |
| `draft-lost-on-error` | 0/3 | 3/3 |
| `enter-during-ime` | 1/3 | 3/3 |
| `failure-drawn-as-empty` | 1/3 | 3/3 |
| every other planted case | 3/3 | 3/3 |

These are the kinds of bug Codex kept finding after autoreview said `CLEAN`:
limits, schedules, failure paths and keyboard input. In a bundle, the old
reviewer spent its attention on the security and race cases and passed over
these. The hunt list makes it walk each kind on every file.

What this does not show: three trials per bundle is a small sample, and every
fixture is shorter than a real branch. Run it again when the brief or the
model changes, and add a case for each new kind of bug a bot finds after a
`CLEAN`.

## The capped lookup (2026-12-20)

The pagination campaign (JordiParraCrespo/oppenheimer#1335 to #1382) ended on
a bug Codex found after review: the WhatsApp grant resolver looked a bot up by
id or name in the first 100 of `listOwned`, so the 101st bot read as missing.
`resolve-in-capped-list` plants it; `resolve-by-total-ok` is its decoy, the
same lookup done by id and then by a name query whose `total` decides. The
hunt list's Limits item gained one question: is a lookup made in a list that
stops at a page or a cap, and what happens to the row one past it?

| Run | Case caught | Decoy clean |
| --- | --- | --- |
| lone, `origin/main` brief, 2 trials | 2/2 | 2/2 |
| lone, new brief, 2 trials | 2/2 | 2/2 |

Alone, the bug is the only thing on the branch, and both briefs find it. The
bundle `api-c` hides it among four other cases (two of them decoys), with 3
trials each:

| Brief | Planted bugs caught | Decoys clean | Cost |
| --- | --- | --- | --- |
| `origin/main` | 8/9 | 5/6 | $0.76 |
| new | **9/9** | **6/6** | $0.91 |

`resolve-in-capped-list` was caught 3/3 by both. The old brief's misses were
`cron-step-words` once and a noisy finding on `surrogate-cut-ok` once. So the
new question does not decide this case: what it adds is a hunt item that
names the shape, and a case that will fail if a later brief stops catching it.
At three trials, the difference between the two briefs is within noise.

## The whole-code review's misses (2026-12-24)

A review of the whole code found serious bugs that every pull request review
had passed. Three are planted here (`blind-column-save`,
`answer-outlives-source`, `date-by-shape`), with a question each in the hunt
list. `old` is
`api-arch-refactor` at 16ff965f0, `new` is this pull request.

The `claude` CLI was not signed in on this machine, so these runs did not go
through `run.mjs`: a fresh Sonnet subagent got the same prompt over a worktree
laid out as `prepare` does, and `grade` read the findings it returned. No cost
was recorded.

**First run.** Bundle `api-d`, two trials a brief, graded by reading:

| Case | old | new |
| --- | --- | --- |
| `answer-outlives-source` | 0/2 | 2/2 |
| `cron-step-words` | 1/2 | 2/2 |
| `blind-column-save` | 2/2 | 2/2 |
| `date-by-shape` | 2/2 | 2/2 |
| `cap-atomic-ok` (decoy) | 1/2 | 2/2 |

One old reviewer never mentioned the hang; the other saw it and filed it below
the blocking bar. The fixtures were not clean: the file proxy also served the
host's content type inline, the label repository skipped `ScopedRepositoryBase`
(so the decoy `blind-column-save-ok` was rightly flagged), and the task card
read a column that does not exist. All are fixed.

**Second run**, on the fixed fixtures:

| Bundle | Brief | Trials | Planted bugs caught | Decoys clean |
| --- | --- | --- | --- | --- |
| `api-d` | old | 2 | 8/8 | 2/2 |
| `api-d` | new | 2 | 8/8 | 2/2 |
| `api-e` | new | 1 | 2/2 | 2/2 |

With the louder second bug gone, the old brief finds all four too. So the new
questions are not shown to catch more: the first run's gap is two trials on
flawed fixtures. What this adds is cases that fail if a later brief stops
catching these bugs. The `match` of `answer-outlives-source` first refused both
old answers, which named the hang in other words; it was widened and all four
answers graded again.

This pull request first had an architecture reviewer of its own, with two cases
here. The practice review asks the same questions, so both went.

## 2027-01-01: three bugs the whole-code review found

`one-failure-stops-all`, `outage-ends-the-connection` and `last-link-takes-all`, and
the bundle `api-f`. The brief and the hunt list are unchanged. "Failures" covers the
second and "Power" the third. No item names the first, one failed row that stops a
batch: `apps/api/CONTRIBUTING.md` does, and the reviewers found it through that.

The `claude` CLI was not signed in, so again a fresh Sonnet subagent got the
bundle's prompt over a checkout laid out as `prepare` does.

| Bundle | Trials | Planted bugs caught | Decoy's file clean |
| --- | --- | --- | --- |
| `api-f` | 4 | 12/12 | 4/4 |

Only the fourth ran on the fixtures as they are now, and only its answer went through
`grade`. The first three were graded by reading: their fixtures had other real flaws,
which were reported too, and the patterns then took some wrong findings and refused
some right ones. The fourth answer names the three planted bugs and nothing else.

So today's brief finds all three. What the cases add is a failure if a later one
stops doing so. For `last-link-takes-all` the repository now holds the same code done
right (`bot_tools.go`), and every trial compared with it, so it is easier than it was.

A decoy of `one-failure-stops-all` was tried twice and left out: both versions had
a real flaw of their own.
