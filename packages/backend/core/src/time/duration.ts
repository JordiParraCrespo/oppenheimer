import {
  ArgumentInvalidException,
  ArgumentOutOfRangeException,
  ValueObject,
} from '@oppenheimer/backend-ddd';

const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
/** A day is 24 elapsed hours, never a calendar day: DST and leap days do not stretch it. */
const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * How far a scaled count may land from a whole millisecond and still be one,
 * relative to its size: `1.1 * 86_400_000` is `95040000.00000001`, under an
 * ulp off, while a real fraction (`0.5` ms) is off by far more. A count of
 * milliseconds is not scaled, so it gets no slack at all.
 */
const ROUNDING_SLACK = 2 * Number.EPSILON;

/**
 * The milliseconds `count` units make, or the argument exception that says why
 * they cannot: a count that is not a finite number is invalid, a product that is
 * not a whole number of milliseconds (beyond float rounding) is invalid, and one
 * past `Number.MAX_SAFE_INTEGER` is out of range.
 */
export function checkedMilliseconds(count: unknown, unit: number, what: string): number {
  if (typeof count !== 'number' || !Number.isFinite(count)) {
    throw new ArgumentInvalidException(`${what} must be a finite number, got ${String(count)}`);
  }
  const product = count * unit;
  if (!Number.isFinite(product) || Math.abs(product) > Number.MAX_SAFE_INTEGER) {
    throw new ArgumentOutOfRangeException(`${what} is past the safe millisecond range`);
  }
  const ms = Math.round(product);
  const slack = unit === 1 ? 0 : Math.abs(product) * ROUNDING_SLACK;
  if (Math.abs(product - ms) > slack) {
    throw new ArgumentInvalidException(`${what} must be a whole number of milliseconds`);
  }
  return ms + 0;
}

/**
 * A signed span of elapsed time, held as whole milliseconds within
 * `Number.MAX_SAFE_INTEGER`. Immutable: arithmetic returns a new `Duration`,
 * and a result past the safe range throws `ArgumentOutOfRangeException`.
 */
export class Duration extends ValueObject<number> {
  static readonly ZERO = new Duration(0);

  private constructor(milliseconds: number) {
    super({ value: milliseconds });
    Object.freeze(this.props);
    Object.freeze(this);
  }

  static milliseconds(count: number): Duration {
    return new Duration(checkedMilliseconds(count, 1, 'Duration'));
  }

  static seconds(count: number): Duration {
    return new Duration(checkedMilliseconds(count, MS_PER_SECOND, 'Duration'));
  }

  static minutes(count: number): Duration {
    return new Duration(checkedMilliseconds(count, MS_PER_MINUTE, 'Duration'));
  }

  static hours(count: number): Duration {
    return new Duration(checkedMilliseconds(count, MS_PER_HOUR, 'Duration'));
  }

  /** `count` × 24 elapsed hours. */
  static days(count: number): Duration {
    return new Duration(checkedMilliseconds(count, MS_PER_DAY, 'Duration'));
  }

  protected validate(): void {}

  toMilliseconds(): number {
    return this.props.value;
  }

  plus(other: Duration): Duration {
    return Duration.milliseconds(this.props.value + Duration.of(other).props.value);
  }

  minus(other: Duration): Duration {
    return Duration.milliseconds(this.props.value - Duration.of(other).props.value);
  }

  negated(): Duration {
    return new Duration(-this.props.value + 0);
  }

  isNegative(): boolean {
    return this.props.value < 0;
  }

  compareTo(other: Duration): number {
    return Math.sign(this.props.value - Duration.of(other).props.value);
  }

  override equals(other?: Duration): boolean {
    return other instanceof Duration && other.props.value === this.props.value;
  }

  toJSON(): number {
    return this.props.value;
  }

  /** `value`, refused unless it is a `Duration`: a JS caller can pass anything. */
  static of(value: unknown): Duration {
    if (!(value instanceof Duration)) {
      throw new ArgumentInvalidException('Expected a Duration');
    }
    return value;
  }
}
