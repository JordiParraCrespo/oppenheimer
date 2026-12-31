import BigNumber from 'bignumber.js';
import { minorUnits } from './currency';
import {
  addDecimal,
  compareDecimal,
  divideDecimal,
  fromDecimal,
  multiplyDecimal,
  QUOTED_VALUE_MAX_CHARS,
  type RoundingMode,
  roundDecimal,
  toDecimal,
} from './decimal';
import { MathError } from './errors';

export interface MoneyJson {
  amount: string;
  currency: string;
}

/**
 * An exact amount in one ISO 4217 currency. Addition, subtraction and
 * multiplication stay exact, so a product can carry more digits than the
 * currency's minor unit until it is rounded with `round`; division always
 * rounds to the minor unit, with the mode the caller names. Two amounts in
 * different currencies never combine.
 */
export class Money {
  readonly currency: string;
  readonly scale: number;
  private readonly value: BigNumber;

  private constructor(value: BigNumber, currency: string, scale: number) {
    this.value = value;
    this.currency = currency;
    this.scale = scale;
  }

  /** `amount` is a decimal string (`"12.5"`, `"-0.005"`); any number of digits is kept exactly. */
  static of(amount: string, currency: string): Money {
    const scale = minorUnits(currency);
    return new Money(toDecimal(amount), currency, scale);
  }

  static zero(currency: string): Money {
    return Money.of('0', currency);
  }

  static fromJSON(json: MoneyJson): Money {
    return Money.of(json?.amount, json?.currency);
  }

  /**
   * `minor` is an integer string counted in the currency's minor unit:
   * `"1234"` EUR is `"12.34"` EUR, `"1234"` KWD is `"1.234"` KWD. A fraction,
   * even `"1.0"`, is refused rather than rounded.
   */
  static fromMinorUnits(minor: string, currency: string): Money {
    const scale = minorUnits(currency);
    const value = toDecimal(minor);
    if (minor.includes('.')) {
      throw new MathError(
        'fractional_minor_units',
        `Minor units must be an integer string: ${JSON.stringify(minor.slice(0, QUOTED_VALUE_MAX_CHARS))}`,
      );
    }
    return new Money(multiplyDecimal(value, toDecimal(tenToThe(-scale))), currency, scale);
  }

  /** At least the currency's minor-unit digits (`"1.50"` EUR, `"100"` JPY), more if it is unrounded. */
  get amount(): string {
    return fromDecimal(this.value, this.scale);
  }

  add(other: Money): Money {
    return this.with(addDecimal(this.value, this.same(other).value));
  }

  subtract(other: Money): Money {
    return this.with(addDecimal(this.value, this.same(other).value.negated()));
  }

  /** Exact: `"0.07"` × `"19.99"` EUR is `"1.3993"` EUR until it is rounded. */
  multiply(factor: string): Money {
    return this.with(multiplyDecimal(this.value, toDecimal(factor)));
  }

  /** Rounded to the currency's minor unit with `rounding`; rejects a zero divisor. */
  divide(divisor: string, options: { rounding: RoundingMode }): Money {
    return this.with(
      divideDecimal(this.value, toDecimal(divisor), {
        scale: this.scale,
        rounding: options?.rounding,
      }),
    );
  }

  /** Rounded to the currency's minor unit. */
  round(options: { rounding: RoundingMode }): Money {
    return this.with(roundDecimal(this.value, { scale: this.scale, rounding: options?.rounding }));
  }

  /** Whether the amount needs no rounding to be paid in the currency's minor unit. */
  isRounded(): boolean {
    return (this.value.decimalPlaces() ?? 0) <= this.scale;
  }

  /**
   * The amount as an integer string of minor units (`"12.34"` EUR is
   * `"1234"`). An amount finer than the minor unit is refused, not rounded:
   * `round` it first.
   */
  toMinorUnits(): string {
    if (!this.isRounded()) {
      throw new MathError(
        'fractional_minor_units',
        `An amount finer than one ${this.currency} minor unit; round it first`,
      );
    }
    return fromDecimal(multiplyDecimal(this.value, toDecimal(tenToThe(this.scale))));
  }

  negate(): Money {
    return this.with(this.value.negated());
  }

  compare(other: Money): -1 | 0 | 1 {
    return compareDecimal(this.value, this.same(other).value);
  }

  equals(other: Money): boolean {
    return this.compare(other) === 0;
  }

  isZero(): boolean {
    return this.value.isZero();
  }

  isNegative(): boolean {
    return this.value.isNegative() && !this.value.isZero();
  }

  toJSON(): MoneyJson {
    return { amount: this.amount, currency: this.currency };
  }

  toString(): string {
    return `${this.amount} ${this.currency}`;
  }

  private with(value: BigNumber): Money {
    return new Money(value, this.currency, this.scale);
  }

  private same(other: Money): Money {
    if (!(other instanceof Money)) {
      throw new MathError('currency_mismatch', 'Expected an amount of money');
    }
    if (other.currency !== this.currency) {
      throw new MathError(
        'currency_mismatch',
        `Cannot combine ${this.currency} with ${other.currency}`,
      );
    }
    return other;
  }
}

/** `10^exponent` as a decimal string, for an exponent within a minor unit's digits. */
function tenToThe(exponent: number): string {
  return exponent < 0 ? `0.${'0'.repeat(-exponent - 1)}1` : `1${'0'.repeat(exponent)}`;
}
