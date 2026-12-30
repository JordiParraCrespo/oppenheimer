/**
 * Exact arithmetic for figures that are JavaScript numbers on the wire: a cost
 * in dollars, a price, a rate. `@oppenheimer/math` takes and returns decimal
 * strings only; this is the one place a number becomes one and comes back.
 *
 * A number is read as the decimal it prints as (`0.1` is one tenth, not the
 * double beside it), which is exact for a figure of up to 15 significant
 * digits. Past that the double has already lost digits, and nothing here can
 * bring them back: such a value has to arrive as a string.
 */
import { SafeMath } from '@oppenheimer/math';

export { minorUnits } from '@oppenheimer/math';

/** A finite number as a plain decimal string: `1e-7` is `0.0000001`. Throws on `NaN` and infinities. */
export function decimalOf(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError(`Not a finite number: ${value}`);
  const [digits = '0', exponent] = String(value).split('e');
  if (exponent === undefined) return digits;
  const power = Number(exponent);
  const scale = power < 0 ? `0.${'0'.repeat(-power - 1)}1` : `1${'0'.repeat(power)}`;
  return SafeMath.multiply(digits, scale);
}

/** The sum with no drift: ten times `0.1` is `1`. An empty list is `0`. */
export function sumExact(values: readonly number[]): number {
  return Number(values.reduce((total, value) => SafeMath.add(total, decimalOf(value)), '0'));
}

/** Digits kept by `divideExact`: more than a double shows, so rounding its result to cents rounds once. */
const QUOTIENT_SCALE = 18;

/** `dividend / divisor`, divided as decimals. A zero divisor throws `division_by_zero`. */
export function divideExact(dividend: number, divisor: number): number {
  return Number(
    SafeMath.divide(decimalOf(dividend), decimalOf(divisor), {
      scale: QUOTIENT_SCALE,
      rounding: 'half-even',
    }),
  );
}

/**
 * Rounded to `scale` digits, a tie going up as `Math.round` sends it (`-2.5`
 * to `-2`), but on the decimal itself: `1.005` to two digits is `1.01`, where
 * `Math.round(1.005 * 100) / 100` is `1`.
 */
export function roundHalfUp(value: number, scale: number): number {
  return Number(
    SafeMath.round(decimalOf(value), { scale, rounding: value < 0 ? 'half-down' : 'half-up' }),
  );
}

/** With exactly `scale` digits, a tie going away from zero as `Number.prototype.toFixed` sends it. */
export function toFixedExact(value: number, scale: number): string {
  return SafeMath.toFixed(decimalOf(value), { scale, rounding: 'half-up' });
}
