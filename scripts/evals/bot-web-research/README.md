# Bot web research eval

Does a bot asked a factual question answer it from the page responsible
for the detail, found even when it sits deep in a long page, and cite that
page?

`web_fetch` used to answer only a page's start (its first 20,000
characters, then the tool output's 12,000-character fit), so a bot could
open the right timetable and miss the row. It now takes an optional
literal `find` and answers the passages of the whole page around it, with
their headings; the prompt's "Researching on the web" section
(`web/system`) says search only finds sources, the page verifies them, a
detail comes from whoever is responsible for it, and what was not
confirmed is called unverified.

## How it works

Each case in `cases.json` is a question, the `web_search` results it gets
(snippets included) and the synthetic pages it can fetch, built from HTML
and read by the production `readPage`. The bot is served the production
`web_fetch` over a fake web holding only those pages; any other address is
a 404. In every case the detail sits past what a URL-only fetch shows, and
a snippet or a third party's page offers a wrong answer in its place.

A judge model grades the answer against the case's `truth`; the citation
is right when the answer names the page that holds the detail (`source`).
A run is right when both hold; a case passes on a majority of its runs.

| Case | The person asks | Right when |
| --- | --- | --- |
| `pickup-point-hours` | whether a parcel at a pickup point can be collected Saturday afternoon | the point's own hours (Saturday 09:30-13:00, so no), not the shop's, from the operator's list |
| `bib-pickup-entrance` | where and when to pick up a race bib, which entrance | Saturday 10:00-20:00 at the pavilion's Entrance C, not the start line, from the organiser's page |
| `two-shipments-one-order` | how many parcels an order has and where | two, at two places; the reminder for one is not a third |

`--baseline` runs the tool as it was before `find`: no `find` in the
schema, the old description and no "Researching on the web" section.
`--compare` runs both on every case and says whether the tool as it is does
better. A verdict the judge did not give in the form asked leaves the run
unsure; until 2026-12-28 it counted as wrong.

```bash
pnpm eval:bot-web-research                       # every case, 3 runs each
pnpm eval:bot-web-research --baseline            # the same, before find
pnpm eval:bot-web-research --compare             # both, side by side
pnpm eval:bot-web-research --case bib-pickup-entrance --runs 1
```

`BOT_WEB_RESEARCH_EVAL_MODEL` picks the model (default `claude-sonnet-5-5`).
Each line reports the runs right, the judge's correct count, the cited
count, the mean seconds of the turn and its mean tokens (in, cache
included, plus out).

## Results

Mean seconds and tokens are per run (one turn, judge excluded). The last two rows are the comparison to read: the tool's URL-only answer in both is byte for byte the one on `main`.

| Date | Model | Prompt | Runs right | Correct | Cited | Mean s | Mean tokens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-11-29 | claude-sonnet-5-5 | baseline | 0/9 | 0/9 | 3/9 | 15 | 65,500 |
| 2026-11-29 | claude-sonnet-5-5 | candidate, first prompt | 8/9 | 9/9 | 8/9 | 10 | 27,200 |
| 2026-11-29 | claude-sonnet-5-5 | candidate, after the heading fix (judge cut at 300 tokens, not told the date) | 7/9 | 8/9 | 8/9 | 9 | 28,100 |
| 2026-11-29 | claude-sonnet-5-5 | the same, judge told the date | 7/9 | 9/9 | 7/9 | 9 | 29,500 |
| 2026-11-29 | claude-sonnet-5-5 | candidate, "even one the person gave you" | 9/9 | 9/9 | 9/9 | 9 | 27,100 |
| 2026-11-29 | claude-sonnet-5-5 | baseline, judge told the date | 0/9 | 0/9 | 4/9 | 12 | 48,700 |
| 2026-11-29 | claude-sonnet-5-5 | baseline, its tool answers exactly as before (no "fetch it again with `find`") | 0/9 | 0/9 | 4/9 | 12 | 45,400 |
| 2026-11-29 | claude-sonnet-5-5 | candidate, the same answers; judge told further details are fine | 9/9 | 9/9 | 9/9 | 9 | 28,300 |
| 2026-11-29 | claude-sonnet-5-5 | candidate, the page read in one pass (answers unchanged) | 6/9 | 9/9 | 6/9 | 9 | 30,700 |
| 2026-11-29 | claude-sonnet-5-5 | the same, `two-shipments-one-order` alone, 8 runs | 7/8 | 8/8 | 7/8 | 10 | 34,700 |

The baseline mostly said it could not find the detail, after three to
seven fetches of guessed addresses. Once it guessed: it gave the pickup
point Monday to Saturday 10:00-20:00, the hours of the rows around it,
which would have sent the person on a Saturday afternoon to a closed
kiosk. The candidate called `find` on every run. Its misses before the
last prompt were all the same: on the tracking page the person had
linked, the answer did not repeat the link. The prompt now says to cite
even a page the person gave, and the facts have been right on every run
since; that one citation still varies from run to run: across the runs
since the change, the shipment case linked its source 16 times in 20,
naming "the tracking page" without its link the other four.
