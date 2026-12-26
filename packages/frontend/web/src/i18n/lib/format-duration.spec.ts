import { createInstance } from 'i18next';
import { describe, expect, it } from 'vitest';
import { formatAge } from './format-date';
import {
  formatCountdown,
  formatElapsed,
  formatShortDuration,
  formatTimeAway,
  formatWorkTime,
} from './format-duration';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('formatCountdown', () => {
  it('counts down the way the frames do', () => {
    expect(formatCountdown(14 * HOUR + 56 * MINUTE + 54_000, 'en')).toBe('14h 56m 54s');
    expect(formatCountdown(2 * DAY + 3 * HOUR + 5 * MINUTE, 'en')).toBe('2d 3h 05m');
    expect(formatCountdown(4 * MINUTE + 7_000, 'en')).toBe('4m 07s');
  });

  it('writes the units in the reader’s language', () => {
    expect(formatCountdown(4 * MINUTE + 7_000, 'es')).toBe('4min 07s');
  });

  it('stops at zero', () => {
    expect(formatCountdown(-5_000, 'en')).toBe('0m 00s');
  });
});

/** The banner's time offline, as the host-link frames write it ("2m 14s"). */
describe('formatTimeAway', () => {
  it('keeps the two largest units', () => {
    expect(formatTimeAway(7_000, 'en')).toBe('7s');
    expect(formatTimeAway(2 * MINUTE + 14_000, 'en')).toBe('2m 14s');
    expect(formatTimeAway(HOUR + 3 * MINUTE + 9_000, 'en')).toBe('1h 03m');
    expect(formatTimeAway(2 * DAY + 3 * HOUR, 'en')).toBe('2d 3h');
  });

  it('writes the units in the reader’s language, and never runs backwards', () => {
    expect(formatTimeAway(2 * MINUTE + 14_000, 'es')).toBe('2min 14s');
    expect(formatTimeAway(-5_000, 'en')).toBe('0s');
  });
});

// Each word is its key and the count, so a test reads which word was chosen.
const i18n = createInstance({
  lng: 'en',
  initAsync: false,
  missingInterpolationHandler: () => 'undefined',
  resources: {
    en: {
      translation: {
        common: {
          relative: {
            now: 'now:{{count}}',
            minute: 'minute:{{count}}',
            hour: 'hour:{{count}}',
            day: 'day:{{count}}',
          },
        },
      },
    },
  },
});
void i18n.init();
const { t } = i18n;

describe('formatShortDuration', () => {
  it('keeps the largest unit, in the common.relative words', () => {
    expect(formatShortDuration(30_000, t)).toBe('minute:1');
    expect(formatShortDuration(45 * MINUTE, t)).toBe('minute:45');
    expect(formatShortDuration(5 * HOUR, t)).toBe('hour:5');
    expect(formatShortDuration(3 * DAY, t)).toBe('day:3');
  });

  it('switches to days where the caller says', () => {
    expect(formatShortDuration(45 * HOUR, t)).toBe('day:2');
    expect(formatShortDuration(45 * HOUR, t, 'wait')).toBe('hour:45');
  });
});

/**
 * The provisioning clock. The hour is where this earns its keep: a session
 * stuck "starting" since yesterday has to read as broken, and `1247:33` reads
 * as a bug in the clock instead.
 */
describe('formatElapsed', () => {
  it('pads to mm:ss', () => {
    expect(formatElapsed(0)).toBe('00:00');
    expect(formatElapsed(7_000)).toBe('00:07');
    expect(formatElapsed(72_000)).toBe('01:12');
  });

  it('grows an hours field rather than counting past 60 minutes', () => {
    expect(formatElapsed(3_600_000)).toBe('1:00:00');
    expect(formatElapsed(3_723_000)).toBe('1:02:03');
  });

  it('never runs backwards', () => {
    expect(formatElapsed(-5_000)).toBe('00:00');
  });
});

describe('formatAge', () => {
  const now = new Date('2026-09-28T12:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it('says now under a minute, then the compact age', () => {
    expect(formatAge(ago(30_000), now, t)).toBe('now:undefined');
    expect(formatAge(ago(5 * HOUR), now, t)).toBe('hour:5');
  });
});

// A week of attended time is read in hours: "1d 13h" hides how many hours of
// work that was.
describe('formatWorkTime', () => {
  it('writes hours and padded minutes, never days', () => {
    expect(formatWorkTime(37 * 3600 + 5 * 60, 'en')).toBe('37h 05m');
    expect(formatWorkTime(12 * 60 + 59, 'en')).toBe('12m');
    expect(formatWorkTime(0, 'en')).toBe('0m');
    // A whole hour is the axis's tick, which a 34px column cannot fit as "4h 00m".
    expect(formatWorkTime(4 * 3600, 'en')).toBe('4h');
  });
});
