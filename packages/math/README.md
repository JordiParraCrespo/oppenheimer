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
| `Money` | One amount in one currency. `Money.of(amount, currency)`, `zero`, `fromJSON`; `add`, `subtract`, `multiply(factor)` stay exact; `divide(divisor, { rounding })` and `round({ rounding })` land on the currency's minor unit; `isRounded`, `compare`, `equals`, `negate`, `isZero`, `isNegative`; `amount` and `toJSON()` write at least the minor-unit digits (`'1.50'` EUR, `'100'` JPY, `'1.500'` KWD). |
| `minorUnits`, `isCurrency`, `CURRENCY_MINOR_UNITS` | The ISO 4217 codes with a minor unit and its digits (0, 2, 3 or 4). |
| `MathError` | Every rejection, with a stable `reason`: `invalid_decimal`, `invalid_scale`, `invalid_rounding`, `division_by_zero`, `unknown_currency`, `currency_mismatch`, `out_of_range` (a nonzero value or result outside 10^-1000000 ≤ \|x\| < 10^1000001). |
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

## The currency table

`src/currency.ts` holds ISO 4217 list one's codes with minor units. Funds and
metals with no minor unit (XAU, XDR, …) and withdrawn codes (ANG, BGN) are not
money here. When ISO adds or withdraws a code, edit that table and its spec.

```bash
pnpm --filter @oppenheimer/math build
pnpm --filter @oppenheimer/math test
pnpm --filter @oppenheimer/math lint
```
