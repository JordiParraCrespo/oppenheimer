# @oppenheimer/backend-i18n

## 0.2.0

### Minor Changes

- 5aab64b: Remove helpers nothing called: the formatter's `percentDelta`, `Guard.lengthIsBetween`, `RequestContextService.setCorrelationId`, `ValueObject.isValueObject`, `InboxQuestions`, `directPathSupported` and `columnOf`, and the photograph `auth-workstation.webp`.
- 3f04f21: Code no app used is gone. The web design system drops `MilestoneCard`, `NumberStepper`, `SessionPaneHeader` and `TemplateGrid` with their parts, which only the showcase drew. `@oppenheimer/backend-i18n` drops `relativeShort`, `relativeLong`, `dayBucket` and `isoDay`; `format` still writes a date or a relative time. The package `@oppenheimer/backend-engine`, a second name for `@oppenheimer/agents-sdk`, is removed. No screen, route or email changes.

### Patch Changes

- d11d683: A locale such as `constructor` is no longer taken for a supported one and falls back to the default.
- a592f1f: `currency` scales minor units by the currency's ISO 4217 minor unit (JPY 0, KWD 3) instead of a fixed 100, and keeps every cent of a safe integer by formatting it as an exact decimal.
- d8b6b7a: Costs are summed, divided and rounded as exact decimals through `@oppenheimer/math`: analytics, Stats, the Work tab, a turn's stored cost and `product_lookup`'s totals, so a half cent rounds up instead of falling to the float under it. `@oppenheimer/shared/decimal` is new, and `@oppenheimer/shared/pricing` gains `CostTally`. A turn whose reported cost rounds to $1,000,000 or more, which `numeric(12,6)` cannot hold, now ends with its cost not reported; the write that ended it used to fail. `currency` keeps every digit of an amount past 2^53 given as a string or a `bigint`, and a negative zero in a currency with no minor digits loses its minus sign (`¥0`).
  - @oppenheimer/math@0.1.0

## 0.1.1

### Patch Changes

- 745dcd8: `Translator` builds one `Intl.PluralRules` per locale and reuses it, instead of
  constructing one on every plural lookup. A locale the runtime rejects is
  remembered and falls back to `one`/`other` without throwing again.
