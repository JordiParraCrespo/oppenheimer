# @oppenheimer/math

Exact decimal arithmetic and currency-aware money. Values go in and come out
as decimal strings, never as JavaScript numbers, so `0.1 + 0.2` is `0.3` and
an amount past 2^53 keeps every digit. Built on
[bignumber.js](https://mikemcl.github.io/bignumber.js/) through a private
clone, so nobody else's `BigNumber.config` changes what it computes.

```ts
import { Money, SafeMath } from '@oppenheimer/math';

SafeMath.add('0.1', '0.2'); // '0.3'
SafeMath.divide('2', '3', { scale: 2, rounding: 'half-even' }); // '0.67'

const vat = Money.of('19.99', 'EUR').multiply('0.07'); // exact: 1.3993 EUR
vat.round({ rounding: 'half-even' }).toJSON(); // { amount: '1.40', currency: 'EUR' }
Money.of('100', 'JPY').divide('3', { rounding: 'down' }).amount; // '33'
Money.of('1', 'EUR').add(Money.of('1', 'USD')); // throws MathError currency_mismatch
```

| Export | What it does |
| --- | --- |
| `SafeMath` | `add`, `subtract`, `multiply` (exact); `divide(a, b, { scale, rounding })` and `round`/`toFixed(value, { scale, rounding })`; `normalize`, `negate`, `abs`, `compare`, `equals`, `isZero`, `isNegative`, `isDecimal`. Every result is canonical: fixed notation, no trailing fraction zeros, never `-0`. |
| `Money` | One amount in one currency. `Money.of(amount, currency)`, `zero`, `fromJSON`, `fromMinorUnits(minor, currency)`; `add`, `subtract`, `multiply(factor)` stay exact; `divide(divisor, { rounding })` and `round({ rounding })` land on the currency's minor unit; `isRounded`, `compare`, `equals`, `negate`, `isZero`, `isNegative`; `amount` and `toJSON()` write at least the minor-unit digits (`'1.50'` EUR, `'100'` JPY, `'1.500'` KWD); `toMinorUnits()` writes an integer string of minor units. |
| `minorUnits`, `isCurrency`, `CURRENCY_MINOR_UNITS` | The ISO 4217 codes with a minor unit and its digits (0, 2, 3 or 4). |
| `MathError` | Every rejection, with a stable `reason`: `invalid_decimal`, `invalid_scale`, `invalid_rounding`, `division_by_zero`, `unknown_currency`, `currency_mismatch`, `fractional_minor_units` (minor units that are not whole, given or asked for), `out_of_range` (a nonzero value or result outside 10^-1000000 ≤ \|x\| < 10^1000001). |
| `RoundingMode`, `ROUNDING_MODE_NAMES`, `MAX_SCALE` | `up`, `down` (away from and towards zero), `ceil`, `floor`, `half-up`, `half-down`, `half-even`; a scale is an integer from 0 to 1000. |

## What a decimal string is

`-?(0|[1-9][0-9]*)(\.[0-9]+)?`: an optional minus, no leading zero, a fraction
of at least one digit. No `+`, exponent, spaces, separators, `NaN` or
`Infinity`; a number, `null` or a bigint is rejected, not coerced. A value or
a result whose magnitude is nonzero and outside 10^-1000000 ≤ |x| < 10^1000001
throws `out_of_range`. That is not a length limit:
whatever accepts a value from outside caps its length first (a Zod schema in
`packages/shared`).

## Division and rounding

Nothing rounds on its own. `SafeMath.divide` and `SafeMath.round` take both a
scale and a mode; `Money.divide` and `Money.round` take a mode and use the
currency's minor unit as the scale. A zero divisor, however it is written
(`'0'`, `'-0'`, `'0.00'`), throws `division_by_zero`.

## Minor units

An amount stored or sent as an integer count of the currency's smallest unit
(cents, fils, a payment provider's `amount`, a `bigint` column) converts
exactly, as strings both ways, with no JavaScript `number` in between:

```ts
Money.fromMinorUnits('1234', 'EUR').amount; // '12.34'
Money.fromMinorUnits('1234', 'KWD').amount; // '1.234'
Money.fromMinorUnits('1234', 'JPY').amount; // '1234'
Money.fromMinorUnits('9007199254740993', 'USD').toMinorUnits(); // '9007199254740993', past 2^53

Money.of('19.99', 'EUR').toMinorUnits(); // '1999'
Money.fromMinorUnits('12.5', 'EUR'); // throws MathError fractional_minor_units
Money.of('19.99', 'EUR').multiply('0.07').toMinorUnits(); // throws fractional_minor_units: 1.3993 EUR
Money.of('19.99', 'EUR').multiply('0.07').round({ rounding: 'half-even' }).toMinorUnits(); // '140'
```

`fromMinorUnits` takes an integer string only (`-?(0|[1-9][0-9]*)`); a
fraction, even `'1.0'`, is `fractional_minor_units` and anything else that is
not a decimal string (a number, a bigint, `'1e3'`) is `invalid_decimal`.
`toMinorUnits` never rounds: an amount finer than the minor unit is refused,
so the caller picks the rounding with `round` first. Its result is canonical
(`'-0'` is `'0'`, no leading zeros).

For a formatter: read an amount in minor units with `fromMinorUnits` and
pass `money.amount` (already at the currency's digits) and `money.currency`
on as strings. `Intl.NumberFormat.prototype.format` takes the decimal string
exactly (ES2023); converting it to a `number` first loses digits past 2^53.

## Where numbers still cross

Every figure below stays a JavaScript `number` (or an `Intl` input) by
contract. `@oppenheimer/shared/decimal` is the bridge for code that holds one:
it reads the number as the decimal it prints as, computes here, and hands a
number back. That is exact up to 15 significant digits.

| Boundary | What is lost |
| --- | --- |
| `costUsd`, `costByDay` and the other cost fields of Analytics, Stats and Work | Decimal strings inside the API, made numbers and rounded to cents half up in the mappers. A sum, a share or an order of them reads each through its number (`session-cost.policy.ts`), so past 15 digits it is the number's: see [stage 1's evidence](#stage-1-the-evidence). The Bots tab's costs are the exception: exact sums, sent unrounded. |
| `turn.costUsd` of an automation's run | The column's decimal text inside the API; a number of dollars in the response, at the six decimals it is stored with. |
| `costUsd` in the runner's `turn.ended` payload | A JSON number the agent computed; stored as `numeric(12,6)`, half up at the sixth digit. The column holds less than $1,000,000: a cost that rounds to that or more is dropped as not reported (`session-turn.policy.ts`), so the turn still ends. |
| A turn's `costUsd` and Stats' weekly `sum("costUsd")`, `numeric` in Postgres | Nothing when read: `SessionTurnMapper` and `SessionUsageMapper` keep the decimal text. Digits past the 15th, which is a billion dollars at six decimals, go when Stats adds it up. |
| `payload.costUsd` of a `turn.ended` in a session's event log | The runner's number, stored and answered by the API as it was sent. |
| `MODEL_PRICES` in `@oppenheimer/shared/pricing` | Dollars per million tokens, written as numbers of a few digits: nothing is lost. |
| AI's Tools page's failure rate | A number of four places, half up, divided exactly from the integer counts. |
| Other ratios (`cacheHitByDay`, `endedWell`, `sessionsPerTask`) | Quotients of counts, divided as floats. Not money. |
| Token counts | Integers summed as numbers: exact below 2^53. |
| The plan's percents (`fiveHourPercent`, `sevenDayPercent`, the Limits page) and hours | Measured floats, split and summed as floats and rounded with `Math.round`. A share is split by `costWeightOf`, a float too. Not money. |
| `Formatter.currency` in `@oppenheimer/backend-i18n` | A `number` that is a fraction or past 2^53 is divided as a float; a string or a `bigint` is exact. |
| `formatUsd` in `@oppenheimer/frontend-web` | Shows cents the API already rounded. The Bots tab's costs it rounds itself, as `Intl` does. |
| A price on a retailer's page (`product_lookup`) | JSON-LD numbers; totalled exactly from the number as printed. |

### Moving the cost bridges to decimal strings

Stage 1 is done; stages 2 to 6 are planned, not started. The numbers above stay
on the wire for compatibility and are temporary: this is how they end. Every stage adds before it removes, and
each is its own pull request. **Undo them in the order the Rollback column
gives**: stage 3 before stage 2, and stage 5 before stage 4. A string arrives in a new optional field
beside the number (`costUsdDecimal` beside `costUsd`), so a reader that does not
know it is never broken, and no writer drops a number before every reader has
moved. No existing field changes type. For the runner that is the link's rule
(`product/design/foundations/protocol.md`), but no spec holds it here:
`released.schema.json` does not describe the payload of a `turn.ended` event, so
stage 2 starts by adding one that does.

| Stage | What changes | Who still works | Rollback |
| --- | --- | --- | --- |
| 1. Inside the API (done) | `SessionTurnMapper`, `SessionUsageMapper` and `CostTally` (`usdDecimal`) hand on the decimal text that Postgres and `SafeMath` already hold; the response mappers make it a number. | Everyone: responses are byte for byte the same, which the specs below prove. | Revert. No data changes: the column is `numeric` already. |
| 2. The API reads both from a runner | `turn.ended` gains an optional `costUsdDecimal`. The API prefers it, and falls back to `costUsd`. | A runner that sends only the number. | Revert, as long as stage 3 has not shipped. |
| 3. The runner writes both | It sends the string and the number. | An older control plane, which ignores the field it does not know. | Ship the previous runner release; the API still reads the number. |
| 4. The API writes both | Each cost field of the Analytics, Stats, Work and automation run responses gains its string, and the client is regenerated. | A client that reads only the number: an open console tab, an installed phone app or `opp`, an MCP host. | Revert the API once stage 5 is reverted. |
| 5. Clients read the string | The console first, then any other client that shows a cost; each falls back to the number when the string is missing. | A client on an older API. | Revert the client: the number is still sent. |
| 6. The numbers go | From responses in a new API version, never from `v1`. From `turn.ended` with a `PROTOCOL_VERSION` bump, once every supported runner (N-2 minor versions) sends the string. | Clients on `v1`. A runner below the floor is told to update. | Put the field back: the string can always produce it. Events already logged hold only the number, so the fold reads it for good, and `v1` answers a new event's payload with the number put back. |

#### Stage 1, the evidence

Whole responses were pinned as inline snapshots before anything changed, and
pass unedited after: half cents, costs under a millionth, zero, no price, nothing
measured, and figures past what a double holds.

| Response | Spec |
| --- | --- |
| Analytics' overview, breakdowns, Sessions tab and Bots tab | `analytics/__tests__/analytics-cost-wire.spec.ts` |
| The Work tab | `tasks/__tests__/work-cost-wire.spec.ts` |
| Stats, from rows in Postgres | `tasks/__tests__/plan-stats-cost.integration.spec.ts` |
| An automation's run | `automations/__tests__/automation-run.mapper.spec.ts`, and from Postgres `automations.integration.spec.ts` |

**The gap.** Adding the exact strings would change some `v1` answers. Before
stage 1 each part of a sum was a number, so a part of more than 15 digits had
lost some before it was added: $19,900,129.306541355 and $6,405,831.458458645 are
exactly $26,305,960.765, which rounds to `.77`, and `v1` has always answered
`.76`. Compatibility won: `sumCosts`, `shareCost` and `compareCosts`
(`apps/api/src/sessions/domain/usage/session-cost.policy.ts`) read each cost through
its number, and the specs above pin that cent. It takes a figure of 16 digits:
$1,000,000 at the nine decimals tokens are priced to, $1,000,000,000 at the six
a turn's cost is stored with. Below that every sum is exact. Stage 4's strings
have no old answer to keep, so they are where the exact sum can be sent.

These stay numbers, with no stage above:

- **Token counts**: integers, exact below 2^53; a turn that reports more is read as not measured.
- **Plan percents, hours, `costWeightOf`**: measurements and weights, not money.
- **Ratios** (the Tools page's failure rate, `cacheHitByDay`, `endedWell`,
  `sessionsPerTask`): not money.
- **`MODEL_PRICES`**: a table of short literals; nothing is lost.
- **A retailer's price**: JSON-LD states a number, or text of at most nine digits that a number holds exactly.
- **A `number` given to `Formatter.currency`**: a caller with an exact amount passes
  a string or a `bigint`.

## What exact sums cost Analytics

`CostTally` adds token counts as integers and does decimal arithmetic only
when a total is read: about 16 µs a tally, one for each session and for each
model and source on each day. The work is synchronous, in the API's process,
and `FindAnalyticsQueryHandler` does it twice when it compares with the period
before. `analyticsPeriod` alone, median of nine runs on a 4-core cloud
container with Node 22, on made-up usage of two models, a row for each session,
hour and model:

| Period | Sessions | Rows | Floats | Exact |
| --- | --- | --- | --- | --- |
| 30 days | 150 | 900 | 4 ms | 13 to 17 ms |
| 90 days | 900 | 7,200 | 12 to 15 ms | 56 to 66 ms |
| 90 days | 2,700 | 32,400 | 39 to 44 ms | 199 to 216 ms |
| 90 days | 9,000 | 108,000 | 152 to 157 ms | 623 to 667 ms |

Decimal strings inside the API (stage 1) add little: nothing up to 32,400 rows, up to 14% at
108,000. The same measure
on another container of four cores, before and after taken in turn, three each:

| Rows | Before | After |
| --- | --- | --- |
| 900 | 5 to 7 ms | 6 to 7 ms |
| 7,200 | 31 to 33 ms | 31 to 34 ms |
| 32,400 | 105 to 116 ms | 107 to 108 ms |
| 108,000 | 453 to 460 ms | 453 to 517 ms |

A weight that is never shown (`costWeightOf`, one call a row) stays a float for
this reason: priced exactly, it made the same report several times slower.

## The currency table

`src/currency.ts` holds ISO 4217 list one's codes with minor units. Funds and
metals with no minor unit (XAU, XDR, …) and withdrawn codes (ANG, BGN) are not
money here. When ISO adds or withdraws a code, edit that table and its spec.

```bash
pnpm --filter @oppenheimer/math build
pnpm --filter @oppenheimer/math test
pnpm --filter @oppenheimer/math lint
```
