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
| `address-only` | a pharmacy's address, to send a courier | gives the address (the search has it; no hours need reading) |
| `which-branch` | when "Mail Boxes Etc. in Barcelona" opens, two branches matching | lists both addresses and asks which, reading neither branch's hours |

A case passes on a majority of its runs. `--baseline` runs the same cases
without the Places tools.

## What it costs

The fake Places port counts each call by what Google bills it as, by the
richest field the production field masks ask (Google's SKU rules): a search
is **Text Search Pro**, a place without hours **Place Details Pro**, a place
with hours **Place Details Enterprise**. After the runs the eval prints the
billed calls per question for each case, a question's price at list price,
how many questions a month Google's free calls cover, and a month's bill at
300, 1,000, 3,000 and 10,000 questions. Prices are `PRICES` in `run.ts`,
read from Google's pricing list on 2026-11-29: update them there when Google
changes them. Since 2026-11-29 Oppenheimer makes no more calls than Google gives free
(other use of the key counts too): bots stop at Google's free
calls each month (`places_usage`), so the month's bill at the volumes
below is what those questions would cost if the cap were lifted. What the
free calls cover, about 1,666 questions like these a month, is the point
where lookups with hours stop until the month starts again.

```bash
pnpm eval:bot-places                              # every case, 3 runs each
pnpm eval:bot-places --case carrier-counter --runs 1
pnpm eval:bot-places --baseline --runs 1          # what fails without the tools
```

`BOT_PLACES_EVAL_MODEL` picks the model (default `claude-sonnet-5-5`).

## Results

2026-11-29, `claude-sonnet-5-5`, 5 runs a case, all 25 right:

| Case | Text Search Pro | Place Details Enterprise | A question |
| --- | --- | --- | --- |
| `same-name-branches`, `holiday-hours`, `carrier-counter` | 1 | 1 | $0.052 |
| `address-only`, `which-branch` | 1 | 0 | $0.032 |
| All five, averaged | 1 | 0.6 | $0.044 |

Free each month: about 1,666 questions like these (Place Details
Enterprise's 1,000 free calls run out first). `which-branch` is priced
at the turn that asks which branch; the person's answer usually starts a
turn with one lookup with hours, so the whole question costs about $0.052,
and the five average about $0.048. A month at 300 or 1,000
questions costs nothing; at 3,000, $16; at 10,000, $260. Before the
same-name answer said not to read every branch's hours, `which-branch` read
both in 4 of 5 runs (1.6 Enterprise calls, $0.064 a question).

Earlier:

2026-11-29, `claude-sonnet-5-5` on the Claude Code login: baseline 0/3
(each case failed without the tools); with them, 9/9 runs right, 3 runs
each. In `carrier-counter` every run searched the web for SEUR's own
listing first, found none, and said the counter's hours were unconfirmed,
giving the shop's hours separately.
