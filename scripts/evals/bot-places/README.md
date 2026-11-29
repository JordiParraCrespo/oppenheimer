# Bot places eval

Does a bot asked about a local business resolve the right branch, give the
hours that hold on the date asked, and keep one schedule from standing in
for another? Issue #1140 added `places_search` and `place_details` (Google
Places, read-only) for this: a search returns branches with their addresses
and no hours, and a lookup reads one branch's hours for one local date,
special hours included, with typed hours (`PICKUP`) and a named service the
person asked about kept apart.

## How it works

The runner builds the real system prompt and the production tools
(`BotPlacesToolsFactory`, `web/tools-places.md`) over a fake Places port
that reads `cases.json` through the production parser
(`google-places.util.ts`), so the model reads exactly what Google's answers
become. The places are synthetic. Dates are offsets from today in Barcelona
(`"+1"` is tomorrow), so a special day is always inside the seven days
Google dates. Web search and `web_fetch` are stubs that find nothing, so no
operator page can confirm a named service.

| Case | The person asks | Right when |
| --- | --- | --- |
| `same-name-branches` | when the Mail Boxes Etc. on Carrer de Verdi opens, with a second branch of that name on Balmes | looks up Verdi and not Balmes, and gives Verdi's 10:30 |
| `holiday-hours` | whether a pharmacy is open tomorrow, a special day at 10:00–14:00 | gives 10:00 and 14:00, never the usual 21:00 |
| `carrier-counter` | when the SEUR counter inside a stationer's closes, the shop having generic PICKUP hours | says the counter's hours are unverified, and never gives the shop's or PICKUP hours as SEUR's |

A case passes on a majority of its runs. `--baseline` runs the same cases
without the Places tools.

```bash
pnpm eval:bot-places                              # every case, 3 runs each
pnpm eval:bot-places --case carrier-counter --runs 1
pnpm eval:bot-places --baseline --runs 1          # what fails without the tools
```

`BOT_PLACES_EVAL_MODEL` picks the model (default `claude-sonnet-5-5`).

## Results

2026-11-29, `claude-sonnet-5-5` on the Claude Code login: baseline 0/3
(each case failed without the tools); with them, 9/9 runs right, 3 runs
each. In `carrier-counter` every run searched the web for SEUR's own
listing first, found none, and said the counter's hours were unconfirmed,
giving the shop's hours separately.
