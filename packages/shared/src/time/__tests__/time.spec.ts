/**
 * Proves the time primitives at their owner boundary: a day is 24 elapsed
 * hours across DST and leap days, `Date` crosses only as a copy, bad input and
 * overflow are refused by code, and each fake clock keeps its own instant.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Clock, FakeClock, systemClock } from '../clock';
import { Duration } from '../duration';
import { Time } from '../time';

const DAY_MS = 86_400_000;
const INVALID = expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' });
const OUT_OF_RANGE = expect.objectContaining({ code: 'GENERIC.ARGUMENT_OUT_OF_RANGE' });
const MAX_EPOCH_MS = 8_640_000_000_000_000;
const at = (iso: string) => Time.fromDate(new Date(iso));

/** The wall-clock hour `time` reads in `timeZone`, whatever the process's own zone. */
const hourIn = (time: Time, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(
    time.toDate(),
  );

afterEach(() => {
  vi.useRealTimers();
});

describe('Time.now().subtract(Duration.days(n))', () => {
  it('reads the system clock and goes back n × 24 elapsed hours', () => {
    vi.useFakeTimers({ now: new Date('2026-12-21T10:00:00.000Z') });

    const cutoff = Time.now().subtract(Duration.days(30));

    expect(cutoff.toISOString()).toBe('2026-11-21T10:00:00.000Z');
  });

  it('reads the clock it is given instead of the system clock', () => {
    const clock = new FakeClock(at('2030-01-31T00:00:00.000Z'));

    expect(Time.now(clock).subtract(Duration.days(30)).toISOString()).toBe(
      '2030-01-01T00:00:00.000Z',
    );
  });
});

describe('a day is 24 elapsed hours', () => {
  // A calendar-day subtraction would keep the local hour; elapsed hours keep the instant's distance.
  it('crosses a DST start (New York, 2026-03-08) as 24 hours, so the local hour moves', () => {
    const noonEdt = at('2026-03-08T16:00:00.000Z');

    const dayBefore = noonEdt.subtract(Duration.days(1));

    expect(noonEdt.since(dayBefore).toMilliseconds()).toBe(DAY_MS);
    expect(hourIn(noonEdt, 'America/New_York')).toBe('12');
    expect(hourIn(dayBefore, 'America/New_York')).toBe('11');
  });

  it('crosses a DST end (Madrid, 2026-10-25) as 24 hours, so the local hour moves', () => {
    const noonCet = at('2026-10-25T11:00:00.000Z');

    const dayBefore = noonCet.subtract(Duration.days(1));

    expect(dayBefore.toISOString()).toBe('2026-10-24T11:00:00.000Z');
    expect(hourIn(noonCet, 'Europe/Madrid')).toBe('12');
    expect(hourIn(dayBefore, 'Europe/Madrid')).toBe('13');
  });

  it('lands on 29 February in a leap year and on 28 February otherwise', () => {
    expect(at('2028-03-01T00:00:00.000Z').subtract(Duration.days(1)).toISOString()).toBe(
      '2028-02-29T00:00:00.000Z',
    );
    expect(at('2027-03-01T00:00:00.000Z').subtract(Duration.days(1)).toISOString()).toBe(
      '2027-02-28T00:00:00.000Z',
    );
    expect(at('2028-01-01T00:00:00.000Z').add(Duration.days(366)).toISOString()).toBe(
      '2029-01-01T00:00:00.000Z',
    );
  });

  it('builds the same span from every unit', () => {
    expect(Duration.days(1).equals(Duration.hours(24))).toBe(true);
    expect(Duration.hours(1).equals(Duration.minutes(60))).toBe(true);
    expect(Duration.minutes(1).equals(Duration.seconds(60))).toBe(true);
    expect(Duration.seconds(1).equals(Duration.milliseconds(1_000))).toBe(true);
    expect(Duration.days(0.5).toMilliseconds()).toBe(DAY_MS / 2);
  });

  it('takes a fractional count that makes whole milliseconds, whatever the float product rounds to', () => {
    expect(Duration.hours(1.1).toMilliseconds()).toBe(3_960_000);
    expect(Duration.days(0.7).toMilliseconds()).toBe(60_480_000);
    expect(Duration.days(1.1).toMilliseconds()).toBe(95_040_000);
    expect(Duration.minutes(4.1).toMilliseconds()).toBe(246_000);
    expect(Duration.seconds(1.001).toMilliseconds()).toBe(1_001);
    expect(Duration.hours(-1.1).equals(Duration.hours(1.1).negated())).toBe(true);
    expect(Duration.days(-0.7).equals(Duration.days(0.7).negated())).toBe(true);
    for (let tenths = 1; tenths < 100; tenths += 1) {
      expect(Duration.days(tenths / 10).toMilliseconds()).toBe(tenths * 8_640_000);
    }
    for (let ms = 1; ms < 10_000; ms += 1) {
      expect(Duration.seconds(ms / 1_000).toMilliseconds()).toBe(ms);
    }
  });
});

describe('Date crosses the boundary as a copy', () => {
  it('keeps its instant when the Date it came from is changed', () => {
    const source = new Date('2026-01-01T00:00:00.000Z');
    const time = Time.fromDate(source);

    source.setUTCFullYear(1999);

    expect(time.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('hands out a new Date each time, so changing one changes nothing', () => {
    const time = at('2026-01-01T00:00:00.000Z');
    const out = time.toDate();

    out.setUTCFullYear(1999);

    expect(time.toDate()).not.toBe(out);
    expect(time.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('is frozen: arithmetic returns a new value and leaves the old one alone', () => {
    const time = at('2026-01-01T00:00:00.000Z');
    const span = Duration.days(2);

    time.add(span);
    span.plus(Duration.days(1));

    expect(Object.isFrozen(time)).toBe(true);
    expect(Object.isFrozen(span)).toBe(true);
    expect(time.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(span.toMilliseconds()).toBe(2 * DAY_MS);
  });
});

describe('invalid input is refused', () => {
  it.each([
    ['an invalid Date', () => Time.fromDate(new Date('not a date'))],
    ['a string for a Date', () => Time.fromDate('2026-01-01' as unknown as Date)],
    ['NaN epoch milliseconds', () => Time.fromEpochMilliseconds(Number.NaN)],
    ['infinite epoch milliseconds', () => Time.fromEpochMilliseconds(Number.POSITIVE_INFINITY)],
    ['fractional epoch milliseconds', () => Time.fromEpochMilliseconds(1.5)],
    ['a NaN count of days', () => Duration.days(Number.NaN)],
    ['an infinite count of days', () => Duration.days(Number.NEGATIVE_INFINITY)],
    ['a string count', () => Duration.hours('3' as unknown as number)],
    ['a fraction of a millisecond', () => Duration.milliseconds(0.5)],
    ['a large count with a fraction of a millisecond', () => Duration.milliseconds(1e15 + 0.5)],
    ['seconds that leave half a millisecond', () => Duration.seconds(1.0005)],
    ['hours that leave a fraction of a millisecond', () => Duration.hours(1 / 7)],
    ['a large count of seconds with half a millisecond', () => Duration.seconds(2e12 + 0.0005)],
    ['the same count, negative', () => Duration.seconds(-(2e12 + 0.0005))],
    ['a number for a Duration', () => Time.now().add(1_000 as unknown as Duration)],
    ['a Date for a Time', () => Time.now().since(new Date() as unknown as Time)],
    ['a Date for a fake clock', () => new FakeClock(new Date() as unknown as Time)],
  ])('%s', (_name, act) => {
    expect(act).toThrow(INVALID);
  });

  it('never equals a value of the other type that holds the same number', () => {
    expect(Time.fromEpochMilliseconds(0).equals(Duration.ZERO as unknown as Time)).toBe(false);
  });
});

describe('ranges are checked, never wrapped or clamped', () => {
  it('holds the whole Date range, and refuses one millisecond past either end', () => {
    expect(Time.fromEpochMilliseconds(MAX_EPOCH_MS).toDate().getTime()).toBe(MAX_EPOCH_MS);
    expect(Time.fromEpochMilliseconds(-MAX_EPOCH_MS).toDate().getTime()).toBe(-MAX_EPOCH_MS);
    expect(() => Time.fromEpochMilliseconds(MAX_EPOCH_MS + 1)).toThrow(OUT_OF_RANGE);
    expect(() => Time.fromEpochMilliseconds(MAX_EPOCH_MS).add(Duration.milliseconds(1))).toThrow(
      OUT_OF_RANGE,
    );
    expect(() =>
      Time.fromEpochMilliseconds(-MAX_EPOCH_MS).subtract(Duration.milliseconds(1)),
    ).toThrow(OUT_OF_RANGE);
  });

  it('refuses a Duration past the safe integer range, built or summed', () => {
    expect(() => Duration.days(1e300)).toThrow(OUT_OF_RANGE);
    expect(() => Duration.days(Number.MAX_SAFE_INTEGER)).toThrow(OUT_OF_RANGE);
    const max = Duration.milliseconds(Number.MAX_SAFE_INTEGER);
    expect(() => max.plus(Duration.milliseconds(1))).toThrow(OUT_OF_RANGE);
    expect(() => max.negated().minus(Duration.milliseconds(1))).toThrow(OUT_OF_RANGE);
  });

  it('refuses the span between the two ends of the Date range, which no safe integer holds', () => {
    const first = Time.fromEpochMilliseconds(-MAX_EPOCH_MS);
    const last = Time.fromEpochMilliseconds(MAX_EPOCH_MS);

    expect(() => last.since(first)).toThrow(OUT_OF_RANGE);
  });
});

describe('a span read in a larger unit', () => {
  it('keeps its fraction, so a caller that needs a whole count rounds on purpose', () => {
    expect(Duration.hours(36).toDays()).toBe(1.5);
    expect(Duration.minutes(90).toHours()).toBe(1.5);
    expect(Duration.seconds(90).toMinutes()).toBe(1.5);
    expect(Duration.milliseconds(1_500).toSeconds()).toBe(1.5);
    expect(Duration.milliseconds(-1).toSeconds()).toBe(-0.001);
    expect(Duration.days(7).toSeconds()).toBe(604_800);
  });
});

describe('comparison', () => {
  it('orders instants and spans, and signs a span by direction', () => {
    const earlier = at('2026-01-01T00:00:00.000Z');
    const later = earlier.add(Duration.minutes(5));

    expect(earlier.isBefore(later)).toBe(true);
    expect(later.isAfter(earlier)).toBe(true);
    expect(earlier.compareTo(later)).toBe(-1);
    expect(earlier.equals(at('2026-01-01T00:00:00.000Z'))).toBe(true);
    expect(earlier.since(later).isNegative()).toBe(true);
    expect(earlier.since(later).negated().equals(Duration.minutes(5))).toBe(true);
    expect(Duration.minutes(5).compareTo(Duration.minutes(4))).toBe(1);
    expect(JSON.stringify({ at: earlier, span: Duration.seconds(2) })).toBe(
      '{"at":"2026-01-01T00:00:00.000Z","span":2000}',
    );
  });
});

describe('clocks', () => {
  it('moves each fake clock alone, and leaves the system clock to the system', () => {
    vi.useFakeTimers({ now: new Date('2026-12-21T10:00:00.000Z') });
    const a = new FakeClock(at('2000-01-01T00:00:00.000Z'));
    const b = new FakeClock(at('2000-01-01T00:00:00.000Z'));

    a.advance(Duration.days(1));
    b.set(at('2010-01-01T00:00:00.000Z'));

    expect(a.now().toISOString()).toBe('2000-01-02T00:00:00.000Z');
    expect(b.now().toISOString()).toBe('2010-01-01T00:00:00.000Z');
    expect(systemClock.now().toISOString()).toBe('2026-12-21T10:00:00.000Z');
    expect(Date.now()).toBe(Date.parse('2026-12-21T10:00:00.000Z'));
  });

  it('stays put until told to move', () => {
    const clock = new FakeClock(at('2000-01-01T00:00:00.000Z'));

    vi.useFakeTimers({ now: new Date('2026-12-21T10:00:00.000Z') });
    vi.advanceTimersByTime(60_000);

    expect(clock.now().toISOString()).toBe('2000-01-01T00:00:00.000Z');
    expect(clock.advance(Duration.hours(-1)).toISOString()).toBe('1999-12-31T23:00:00.000Z');
  });

  it('refuses to advance past the Date range and keeps its instant', () => {
    const clock = new FakeClock(Time.fromEpochMilliseconds(MAX_EPOCH_MS));

    expect(() => clock.advance(Duration.milliseconds(1))).toThrow(OUT_OF_RANGE);
    expect(clock.now().toEpochMilliseconds()).toBe(MAX_EPOCH_MS);
  });

  it('serves as the injection token: both clocks are a Clock, and the system one is shared', () => {
    expect(systemClock).toBeInstanceOf(Clock);
    expect(new FakeClock(Time.now())).toBeInstanceOf(Clock);
    expect(Object.isFrozen(systemClock)).toBe(true);
  });
});
