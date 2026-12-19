# Subscriptions: what the plans cost, and when each renews

Proposed 2026-12-19, at the owner's request ("I would like to track my
subscriptions in analytics: how much I'm spending, renewals"). A fifth page
under Analytics → AI, after Limits: `/analytics/ai/subscriptions`.

## 1. The question

*What do my AI plans cost me, when does each renew, and is it worth it?*
Analytics already prices the work at API prices (`analytics.md`) and reads
the plans' limits (Limits). It does not know what the person pays: no agent
reports its bill, and the runner's readings name a window, not a plan or a
price. So the plans are **entered by hand**, once each.

## 2. What a subscription is

A row of `subscription`, owned by the workspace like the calendar's events:

- **name** ("Claude Max", "ChatGPT Pro", "Z.ai coding plan"), at most 80;
- **price a cycle**, in minor units of an **ISO 4217 currency** (`USD` by
  default), and a **cycle**, monthly or yearly;
- **the first charge**, a day: every renewal falls on its day of the month,
  counted from it (a plan started on the 31st renews on 30 April and on
  28 or 29 February, and on the 31st again after). Renewals are computed,
  never stored, so a row never goes stale as the days pass;
- **its last day**, once cancelled: no renewal falls on or after it. Removing
  a plan forgets what it charged; ending it keeps its history.

A workspace keeps at most 100. The rules for the dates live once in
`@oppenheimer/shared/subscriptions` (`chargesBetween`, `nextRenewal`), which
the console reads; the API checks only the row's shape.

The routes are `GET/POST /v1/subscriptions` and `PATCH/DELETE
/v1/subscriptions/{id}`, under a new `Subscription` subject and the
`subscriptions:read` / `subscriptions:write` scopes; the owner role manages it.

## 3. The page

The shape every AI page has: tiles, then a table.

| Tile | Figure |
|------|--------|
| Spent | What the plans charged in the range's days, a line per currency, never summed across currencies |
| A month | What the plans running today cost a month, a yearly one spread over twelve |
| Next renewal | The soonest charge on or after today, with its plan and amount |
| Worth at API prices | The range's cost at API prices (sessions and bots, as the Overview counts it) over what the USD plans running today cost for the same days, as "4.2×" |

The table lists every plan: its name and where it stands (Renews, Ends on a
day, Starts on a day, Ended), its price a cycle, what it charged in the
range and its next renewal, with Edit and Remove in the row's menu. Running
plans come first by their next renewal, then those not started, then those
that ended. *Add subscription* sits on the table's head and in the empty
state.

A plan is the workspace's, not a project's: a picked project narrows only
the API-price figure the last tile sets against the plans.

## 4. Not now

- Reading the bill from the vendor or from mail receipts.
- Converting currencies: a figure in two currencies says both.
- A reminder before a renewal (the Inbox or a bot could; nobody asked yet).
- Tying a plan to the agent whose limits Limits reads.
