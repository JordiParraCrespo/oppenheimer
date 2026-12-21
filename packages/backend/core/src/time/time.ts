import {
  ArgumentInvalidException,
  ArgumentOutOfRangeException,
  ValueObject,
} from '@oppenheimer/backend-ddd/domain';
import type { Clock } from './clock';
import { checkedMilliseconds, Duration } from './duration';

/** The ECMAScript time-value range: every `Time` converts to a valid `Date`. */
const MAX_EPOCH_MS = 8_640_000_000_000_000;

/**
 * An instant, held as whole milliseconds since the Unix epoch, independent of
 * any time zone. Immutable: `add` and `subtract` return a new `Time`, and one
 * past the `Date` range throws `ArgumentOutOfRangeException`. `Date` crosses
 * the boundary only through `fromDate` and `toDate`, each of which copies.
 */
export class Time extends ValueObject<number> {
  private constructor(epochMilliseconds: number) {
    super({ value: epochMilliseconds });
    Object.freeze(this.props);
    Object.freeze(this);
  }

  /** The current instant of `clock`; the system clock when none is given. */
  static now(clock?: Clock): Time {
    return clock === undefined ? Time.fromEpochMilliseconds(Date.now()) : clock.now();
  }

  static fromEpochMilliseconds(ms: number): Time {
    const value = checkedMilliseconds(ms, 1, 'Time');
    if (Math.abs(value) > MAX_EPOCH_MS) {
      throw new ArgumentOutOfRangeException('Time is past the Date range');
    }
    return new Time(value);
  }

  /** The instant `date` names. Later changes to `date` do not reach it. */
  static fromDate(date: Date): Time {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
      throw new ArgumentInvalidException('Expected a valid Date');
    }
    return Time.fromEpochMilliseconds(date.getTime());
  }

  protected validate(): void {}

  /** A new `Date` on every call: changing it does not change this `Time`. */
  toDate(): Date {
    return new Date(this.props.value);
  }

  toEpochMilliseconds(): number {
    return this.props.value;
  }

  toISOString(): string {
    return this.toDate().toISOString();
  }

  add(duration: Duration): Time {
    return Time.fromEpochMilliseconds(this.props.value + Duration.of(duration).toMilliseconds());
  }

  subtract(duration: Duration): Time {
    return Time.fromEpochMilliseconds(this.props.value - Duration.of(duration).toMilliseconds());
  }

  /** The elapsed time from `earlier` to this; negative when `earlier` is later. */
  since(earlier: Time): Duration {
    return Duration.milliseconds(this.props.value - Time.of(earlier).props.value);
  }

  isBefore(other: Time): boolean {
    return this.props.value < Time.of(other).props.value;
  }

  isAfter(other: Time): boolean {
    return this.props.value > Time.of(other).props.value;
  }

  compareTo(other: Time): number {
    return Math.sign(this.props.value - Time.of(other).props.value);
  }

  override equals(other?: Time): boolean {
    return other instanceof Time && other.props.value === this.props.value;
  }

  toJSON(): string {
    return this.toISOString();
  }

  private static of(value: unknown): Time {
    if (!(value instanceof Time)) {
      throw new ArgumentInvalidException('Expected a Time');
    }
    return value;
  }
}
