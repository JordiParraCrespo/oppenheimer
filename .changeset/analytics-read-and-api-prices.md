---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
---

`GET /v1/analytics` answers a person's Analytics over a range of days in
their zone: time open and attended, tokens and cost at API prices, the
plan's 5-hour and weekly share, models and tool calls, by day, session,
project and task, and the range before with `compare=true`. Prices come
from `MODEL_PRICES` in `@oppenheimer/shared/pricing`; a model without a
row has no price, never a guess. Plan's Stats now prices the tokens of
turns that reported no cost from the same table.
