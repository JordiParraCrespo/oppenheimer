import { invalidTime, timeOutOfRange } from './errors.js';

const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
/** A day is 24 elapsed hours, never a calendar day: DST and leap days do not stretch it. */
const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * The milliseconds `count` units make, or the error that says why
 * they cannot: a count that is not a finite number is invalid, a count that does
 * not name a whole number of milliseconds is invalid, and one past
 * `Number.MAX_SAFE_INTEGER` is out of range.
 *
 * `1.1 * 3_600_000` lands a hair off `3960000`, so a product that is not whole
 * still counts when its nearest millisecond, divided back, is exactly `count`:
 * the count named that millisecond. A real fraction (`0.5` ms, or half a
 * millisecond on a count of seconds near 2e12) does not divide back, at any
 * size and either sign.
 */
export function checkedMilliseconds(count: unknown, unit: number, what: string): number {
  if (typeof count !== 'number' || !Number.isFinite(count)) {
    throw invalidTime(`${what} must be a finite number, got ${String(count)}`);
  }
  const product = count * unit;
  if (!Number.isFinite(product) || Math.abs(product) > Number.MAX_SAFE_INTEGER) {
    throw timeOutOfRange(`${what} is past the safe millisecond range`);
  }
  const ms = Math.round(product);
  if (ms !== product && ms / unit !== count) {
    throw invalidTime(`${what} must be a whole number of milliseconds`);
  }
  return ms + 0;
}

/**
 * A signed span of elapsed time, held as whole milliseconds within
 * `Number.MAX_SAFE_INTEGER`. Immutable: arithmetic returns a new `Duration`,
 * and a result past the safe range is refused.
 */
export class Duration {
  static readonly ZERO = new Duration(0);

  private constructor(private readonly ms: number) {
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

  toMilliseconds(): number {
    return this.ms;
  }

  /** The span in seconds, with its fraction: `Duration.milliseconds(1_500)` is `1.5`. */
  toSeconds(): number {
    return this.ms / MS_PER_SECOND;
  }

  toMinutes(): number {
    return this.ms / MS_PER_MINUTE;
  }

  toHours(): number {
    return this.ms / MS_PER_HOUR;
  }

  /** The span in days of 24 elapsed hours, with its fraction. */
  toDays(): number {
    return this.ms / MS_PER_DAY;
  }

  /** The milliseconds, as a backend value object unpacks: an entity's props holding one stay plain data. */
  unpack(): number {
    return this.ms;
  }

  plus(other: Duration): Duration {
    return Duration.milliseconds(this.ms + Duration.of(other).ms);
  }

  minus(other: Duration): Duration {
    return Duration.milliseconds(this.ms - Duration.of(other).ms);
  }

  negated(): Duration {
    return new Duration(-this.ms + 0);
  }

  isNegative(): boolean {
    return this.ms < 0;
  }

  compareTo(other: Duration): number {
    return Math.sign(this.ms - Duration.of(other).ms);
  }

  equals(other?: Duration): boolean {
    return other instanceof Duration && other.ms === this.ms;
  }

  toJSON(): number {
    return this.ms;
  }

  /** `value`, refused unless it is a `Duration`: a JS caller can pass anything. */
  static of(value: unknown): Duration {
    if (!(value instanceof Duration)) {
      throw invalidTime('Expected a Duration');
    }
    return value;
  }
}
