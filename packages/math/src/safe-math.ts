import {
  addDecimal,
  compareDecimal,
  divideDecimal,
  fromDecimal,
  isDecimal,
  multiplyDecimal,
  type RoundingOptions,
  roundDecimal,
  toDecimal,
} from './decimal';

/**
 * Exact arithmetic on decimal strings. Every argument is validated
 * (`isDecimal`), and every result is a decimal string in fixed notation with
 * its trailing fraction zeros dropped. Addition, subtraction and
 * multiplication are exact; division and rounding take an explicit scale and
 * rounding mode.
 */
export const SafeMath = Object.freeze({
  isDecimal,

  /** The same value written canonically: `"1.50"` is `"1.5"`, `"-0"` is `"0"`. */
  normalize(value: string): string {
    return fromDecimal(toDecimal(value));
  },

  add(a: string, b: string): string {
    return fromDecimal(addDecimal(toDecimal(a), toDecimal(b)));
  },

  subtract(a: string, b: string): string {
    return fromDecimal(addDecimal(toDecimal(a), toDecimal(b).negated()));
  },

  multiply(a: string, b: string): string {
    return fromDecimal(multiplyDecimal(toDecimal(a), toDecimal(b)));
  },

  /** Rejects a zero divisor. The quotient is rounded to `scale` digits. */
  divide(dividend: string, divisor: string, options: RoundingOptions): string {
    return fromDecimal(divideDecimal(toDecimal(dividend), toDecimal(divisor), options));
  },

  round(value: string, options: RoundingOptions): string {
    return fromDecimal(roundDecimal(toDecimal(value), options));
  },

  /** The value with exactly `scale` digits after the point, rounded as asked. */
  toFixed(value: string, options: RoundingOptions): string {
    return fromDecimal(roundDecimal(toDecimal(value), options), options.scale);
  },

  negate(value: string): string {
    return fromDecimal(toDecimal(value).negated());
  },

  abs(value: string): string {
    return fromDecimal(toDecimal(value).abs());
  },

  compare(a: string, b: string): -1 | 0 | 1 {
    return compareDecimal(toDecimal(a), toDecimal(b));
  },

  equals(a: string, b: string): boolean {
    return toDecimal(a).isEqualTo(toDecimal(b));
  },

  isZero(value: string): boolean {
    return toDecimal(value).isZero();
  },

  isNegative(value: string): boolean {
    const decimal = toDecimal(value);
    return decimal.isNegative() && !decimal.isZero();
  },
});
