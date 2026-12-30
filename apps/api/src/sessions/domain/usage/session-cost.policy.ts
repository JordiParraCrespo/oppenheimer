import { decimalOf, divideExact, sumExact } from '@oppenheimer/shared/decimal';

/**
 * Arithmetic on costs that are decimal strings: exact, on the figures `v1`
 * sends. Each operand is read through the number it is sent as, which changes
 * nothing up to 15 digits. Past them (a million dollars, at the nine decimals
 * tokens are priced to) the exact string can round to another cent, and a `v1`
 * figure may not move.
 */

/** What costs come to together; `0` for none. */
export function sumCosts(costs: readonly string[]): string {
  return decimalOf(sumExact(costs.map(Number)));
}

/** A cost shared equally between `parts`, which is not 0. */
export function shareCost(costUsd: string, parts: number): string {
  return decimalOf(divideExact(Number(costUsd), parts));
}

/** Orders two costs, the smaller first. */
export function compareCosts(a: string, b: string): number {
  const [left, right] = [Number(a), Number(b)];
  if (left === right) return 0;
  return left < right ? -1 : 1;
}
