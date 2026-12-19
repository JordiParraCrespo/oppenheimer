---
"@oppenheimer/shared": minor
"@oppenheimer/api": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/translations": minor
"@oppenheimer/web": minor
---

Analytics tracks the paid plans you keep. AI → Subscriptions lists each plan
you add by hand (a price a cycle in a currency, monthly or yearly, the day of
its first charge, and its last day once cancelled) and shows what they charged
in the range, what they cost a month, the next renewal, and the range's cost
at API prices against what the plans cost for the same days.

- `@oppenheimer/shared`: the subscription schemas, the `Subscription` subject
  and the `subscriptions:read` / `subscriptions:write` scopes, and
  `@oppenheimer/shared/subscriptions`, which counts a plan's renewals from its
  first charge (a day past a month's end falls on its last day).
- `@oppenheimer/api`: `GET/POST /v1/subscriptions` and
  `PATCH/DELETE /v1/subscriptions/{id}`, on a new `subscription` table.
