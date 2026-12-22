---
"@oppenheimer/shared": minor
"@oppenheimer/backend-i18n": patch
"@oppenheimer/api": patch
---

Costs are summed, divided and rounded as exact decimals through `@oppenheimer/math`: analytics, Stats, the Work tab, a turn's stored cost and `product_lookup`'s totals, so a half cent rounds up instead of falling to the float under it. `@oppenheimer/shared/decimal` is new, and `@oppenheimer/shared/pricing` gains `CostTally`. `currency` keeps every digit of an amount past 2^53 given as a string or a `bigint`, and a negative zero in a currency with no minor digits loses its minus sign (`¥0`).
