# @oppenheimer/math — Agent Instructions

Exact decimals and money. Read the root [`CLAUDE.md`](../../CLAUDE.md) first,
and [`README.md`](./README.md) for the exports.

## Rules

- **Strings in, strings out.** No function takes or returns a JavaScript
  `number` for a value, and no `BigNumber` leaves the package: a caller that
  holds one can reconfigure it or round it by accident.
- **Only the clone in `src/decimal.ts` computes.** Never `new BigNumber(...)`
  or `BigNumber.config`: the shared constructor's settings belong to whoever
  else imports it. The spec reconfigures it and checks nothing here moves.
- **Nothing rounds by default.** Division and rounding take an explicit
  scale (or the currency's minor unit, for `Money`) and a `RoundingMode`; an
  operation that can be exact stays exact.
- **Every rejection is a `MathError` with a `reason`.** A new reason is added
  to `MathErrorReason`, its README row and a spec. These are library errors,
  not API error codes: an API caller maps them onto its own problem document.
- **Money never combines across currencies**, and a currency is a code in
  `src/currency.ts`, nothing else.
- **The length cap is the boundary's.** This package refuses only a value
  whose magnitude is outside 10^-1000000 ≤ |x| < 10^1000001 (`out_of_range`, never `Infinity` or a silent zero);
  whatever accepts a decimal from outside caps its length far below that
  ([`edge-cases.md`](../../.agents/rules/edge-cases.md), on input and limits).
  How an amount is stored (`numeric`, or `bigint` minor units beside a
  `char(3)` currency) is
  [`database-design.md`](../../.agents/rules/database-design.md).
- It builds as CommonJS with `Node16` resolution, unlike the other packages'
  `node`: under `node`, TypeScript reads bignumber.js's browser-global
  typings instead of the CommonJS ones it runs.

## Commands

```bash
pnpm --filter @oppenheimer/math build
pnpm --filter @oppenheimer/math test
pnpm --filter @oppenheimer/math lint
```
