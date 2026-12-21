import BigNumber from 'bignumber.js';
import { minorUnits } from './currency';
import { divideDecimal, fromDecimal, type RoundingMode, roundDecimal, toDecimal } from './decimal';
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

  /** At least the currency's minor-unit digits (`"1.50"` EUR, `"100"` JPY), more if it is unrounded. */
  get amount(): string {
    return fromDecimal(this.value, this.scale);
  }

  add(other: Money): Money {
    return this.with(this.value.plus(this.same(other).value));
  }

  subtract(other: Money): Money {
    return this.with(this.value.minus(this.same(other).value));
  }

  /** Exact: `"0.07"` × `"19.99"` EUR is `"1.3993"` EUR until it is rounded. */
  multiply(factor: string): Money {
    const by = toDecimal(factor);
    const product = this.value.times(by);
    if (product.isZero() && !this.value.isZero() && !by.isZero()) {
      throw new MathError('out_of_range', 'The product is too small to represent');
    }
    return this.with(product);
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

  negate(): Money {
    return this.with(this.value.negated());
  }

  compare(other: Money): -1 | 0 | 1 {
    return this.value.comparedTo(this.same(other).value) as -1 | 0 | 1;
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
    if (!value.isFinite()) {
      throw new MathError('out_of_range', 'The amount is too large to represent');
    }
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
