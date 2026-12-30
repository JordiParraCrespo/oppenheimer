import { checkedMilliseconds, Duration } from './duration.js';
import { invalidTime, timeOutOfRange } from './errors.js';

/** The ECMAScript time-value range: every `Time` converts to a valid `Date`. */
const MAX_EPOCH_MS = 8_640_000_000_000_000;

/**
 * An instant, held as whole milliseconds since the Unix epoch, independent of
 * any time zone. Immutable: `add` and `subtract` return a new `Time`, and one
 * past the `Date` range is refused. `Date` crosses the
 * boundary only through `fromDate` and `toDate`, each of which copies.
 */
export class Time {
  private constructor(private readonly ms: number) {
    Object.freeze(this);
  }

  /** The current instant of `clock` (a `Clock`, which this file cannot name); the system clock when none is given. */
  static now(clock?: { now(): Time }): Time {
    return clock === undefined ? Time.fromEpochMilliseconds(Date.now()) : clock.now();
  }

  static fromEpochMilliseconds(ms: number): Time {
    const value = checkedMilliseconds(ms, 1, 'Time');
    if (Math.abs(value) > MAX_EPOCH_MS) {
      throw timeOutOfRange('Time is past the Date range');
    }
    return new Time(value);
  }

  /** The instant `date` names. Later changes to `date` do not reach it. */
  static fromDate(date: Date): Time {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
      throw invalidTime('Expected a valid Date');
    }
    return Time.fromEpochMilliseconds(date.getTime());
  }

  /** A new `Date` on every call: changing it does not change this `Time`. */
  toDate(): Date {
    return new Date(this.ms);
  }

  toEpochMilliseconds(): number {
    return this.ms;
  }

  /** The epoch milliseconds, as a backend value object unpacks. */
  unpack(): number {
    return this.ms;
  }

  toISOString(): string {
    return this.toDate().toISOString();
  }

  add(duration: Duration): Time {
    return Time.fromEpochMilliseconds(this.ms + Duration.of(duration).toMilliseconds());
  }

  subtract(duration: Duration): Time {
    return Time.fromEpochMilliseconds(this.ms - Duration.of(duration).toMilliseconds());
  }

  /** The elapsed time from `earlier` to this; negative when `earlier` is later. */
  since(earlier: Time): Duration {
    return Duration.milliseconds(this.ms - Time.of(earlier).ms);
  }

  isBefore(other: Time): boolean {
    return this.ms < Time.of(other).ms;
  }

  isAfter(other: Time): boolean {
    return this.ms > Time.of(other).ms;
  }

  compareTo(other: Time): number {
    return Math.sign(this.ms - Time.of(other).ms);
  }

  equals(other?: Time): boolean {
    return other instanceof Time && other.ms === this.ms;
  }

  toJSON(): string {
    return this.toISOString();
  }

  private static of(value: unknown): Time {
    if (!(value instanceof Time)) {
      throw invalidTime('Expected a Time');
    }
    return value;
  }
}
