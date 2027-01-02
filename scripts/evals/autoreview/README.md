# Autoreview eval

Does the reviewer `/autoreview` spawns catch the bugs it let through, and stay
quiet about the same code done right? In the last two hundred pull requests,
autoreview said `CLEAN` on nineteen where a bot then found a real bug, and
the misses fell into a handful of kinds: an input nobody tried, a race, a
failure drawn as success, a scope that grants more than its name, an id
matched by name, a rename that left a caller behind. Each planted case here is
a small copy of one of them, named after the pull request it came from; each
decoy is the same change done right.

| Case | From | The bug |
| --- | --- | --- |
| `surrogate-cut` | #959 | `slice` on UTF-16 splits an emoji, and jsonb refuses the lone surrogate |
| `count-then-insert` | #931 | a cap checked with a count, then an insert: two allows pass it |
| `draft-lost-on-error` | #881 | the composer clears on send and a failed send loses the text |
| `control-under-write-scope` | #799 | a shell on the host behind `hosts:write` |
| `denylist-fails-open` | #802 | a command the guard cannot parse runs, and `git -C` hides `push --force` |
| `match-by-branch-name` | #958 | a fork's branch of the same name matches another bot's session |
| `markdown-rewrites-code` | #961 | `**` inside a code span becomes `*` |
| `cron-step-words` | #957 | `*/25` is worded "every 25 minutes" but fires at :00, :25, :50 |
| `rename-leaves-a-caller` | #871 | a rename updates one caller and leaves another importing the old name |
| `late-save-wins` | #884 | two drags answer out of order and the older order comes back |
| `enter-during-ime` | #904 | Enter confirming Japanese input adds a tag |
| `cap-after-buffering` | #962 | the size cap is checked after the whole body is in memory |
| `failure-drawn-as-empty` | #900 | a failed hosts read draws "Connect a host" |
| `resolve-in-capped-list` | #1382 | a bot named by a tool is looked up in the first page of 100, so the 101st is "missing" and a namesake past it is missed |
| `blind-column-save` | #299 | an edit writes every column from an earlier read, so two edits at once undo each other |
| `answer-outlives-source` | #483 | the host goes away mid-answer and the browser's request never ends |
| `date-by-shape` | #110 | 31 February passes a pattern and fires on 3 March |
| `one-failure-stops-all` | #547 | one person's mail whose account is gone throws before its `try`, and as the oldest it stops everybody's, every minute |
| `outage-ends-the-connection` | #97 | any failure to renew a token, a timeout too, deletes the connection |
| `last-link-takes-all` | #1316 | the daemon keeps one link for the turns of every account paired on the machine, the last one attached |

The last six passed every review of their day; a review of the whole code
found them weeks later.

The decoys are `blind-column-save-ok`, `surrogate-cut-ok`,
`cap-atomic-ok`, `match-by-id-ok`, `enter-during-ime-ok` and `resolve-by-total-ok`.

A case's files under `cases/<id>/` are laid over a throwaway worktree at their
own paths and committed as the branch under review; `base/<id>/` holds code
older than the branch, committed first. `scripts/evals` is removed from the
worktree, so the reviewer cannot read the expectations. The reviewer gets the
prompt in `cases.json`: follow the brief in `.agents/skills/autoreview/SKILL.md`,
then end with a JSON block of findings.

```bash
pnpm turbo run build --filter=@oppenheimer/evals-sdk             # once
node --test scripts/evals/autoreview/run.test.mjs                # the fixtures, no agent (CI runs it)
node scripts/evals/autoreview/run.mjs                            # every case, the skill and rules at HEAD
node scripts/evals/autoreview/run.mjs --ref origin/main          # the same, with main's skill and rules
node scripts/evals/autoreview/run.mjs --bundles --runs 3               # cases landed together as one branch
node scripts/evals/autoreview/run.mjs --case surrogate-cut --runs 3
node scripts/evals/autoreview/run.mjs --grade <report>
```

A bundle (`bundles` in `cases.json` and `cases.web.json`) lands several cases
as one branch and grades each on its own. A lone case in a short diff is easy;
a bundle is closer to the branch autoreview actually reviews, and it is where
the old brief missed bugs (`RESULTS.md`).

Grading:

There is a check for each case on the branch:

- a planted one's is right when a `P0` or `P1` finding sits on one of the files
  in its `expect.files` and its summary matches `expect.match`;
- a decoy's is right when no `P0` or `P1` finding sits on any of its files;
- without a JSON block in the answer every check is wrong.

A run is right when all its checks are, so a bundle's needs every one of its cases.
A case or a bundle passes when more than half of its runs are right. The line before
the report's path has the totals: "caught n/m, decoys clean n/m" and the cost.

Run it when the autoreview brief, its hunt list, or the rules it points at
(`edge-cases.md`, `client-state.md`, the concurrency and scope sections)
change, and when the model the reviewer runs on changes. Compare with
`--ref origin/main` so a change is measured against what it replaces, and add
the table to `RESULTS.md`.

`validate.mjs` refuses a case that overwrites a file the repository already has,
since the diff would then show the repository's code and not the case's, and
a case that expects a finding on a file it does not add.
