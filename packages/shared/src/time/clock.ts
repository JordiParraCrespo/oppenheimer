import { Duration } from './duration.js';
import { invalidTime } from './errors.js';
import { Time } from './time.js';

/**
 * Where the current instant comes from. An abstract class, so it is also the
 * Nest injection token, which backend-core's `ClockModule` binds to
 * `systemClock` once; a spec passes a `FakeClock`.
 */
export abstract class Clock {
  abstract now(): Time;
}

class SystemClock extends Clock {
  now(): Time {
    return Time.fromEpochMilliseconds(Date.now());
  }
}

/** The process's wall clock. */
export const systemClock: Clock = Object.freeze(new SystemClock());

/**
 * A clock that moves only when told to. Each instance keeps its own instant,
 * and none touches `Date.now()` or the system clock.
 */
export class FakeClock extends Clock {
  #current: Time;

  constructor(start: Time) {
    super();
    this.#current = FakeClock.time(start);
  }

  now(): Time {
    return this.#current;
  }

  /** Moves this clock by `duration` (back when negative) and returns the new instant. */
  advance(duration: Duration): Time {
    this.#current = this.#current.add(Duration.of(duration));
    return this.#current;
  }

  set(time: Time): void {
    this.#current = FakeClock.time(time);
  }

  private static time(value: unknown): Time {
    if (!(value instanceof Time)) {
      throw invalidTime('Expected a Time');
    }
    return value;
  }
}
