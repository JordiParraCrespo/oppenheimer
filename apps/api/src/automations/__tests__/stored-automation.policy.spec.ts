import { describe, expect, it } from 'vitest';
import {
  storedPlaceOf,
  storedScheduleOf,
  storedTimeZoneOf,
} from '../domain/stored-automation.policy';

/**
 * What an automation's stored values read as when they are missing or odd.
 * What breaks it: a list that fails on one row, or a schedule that fires at
 * another hour than the one saved.
 */
describe('a stored schedule', () => {
  it('is read as saved, midnight included', () => {
    expect(
      storedScheduleOf({ frequency: 'weekly', hour: 0, minute: 0, days: [1, '3'] }),
    ).toStrictEqual({ frequency: 'weekly', hour: 0, minute: 0, days: [1, 3] });
  });

  it('is every day at nine where it says nothing this build knows', () => {
    const daily = { frequency: 'daily', hour: 9, minute: 0 };
    expect(storedScheduleOf({})).toStrictEqual(daily);
    expect(storedScheduleOf({ frequency: 'fortnightly', hour: null })).toStrictEqual(daily);
  });

  it('keeps its day, date and expression only when each is one', () => {
    const base = { frequency: 'cron', hour: 1, minute: 2 };
    const rest = { dayOfMonth: 3, date: '2026-12-24', expression: '0 9 * * 1' };
    expect(storedScheduleOf({ ...base, ...rest })).toStrictEqual({ ...base, ...rest });
    expect(
      storedScheduleOf({ ...base, days: 1, dayOfMonth: '3', date: 4, expression: null }),
    ).toStrictEqual(base);
  });
});

describe('the other stored values', () => {
  it('read a schedule with no zone in UTC', () => {
    expect(storedTimeZoneOf('Europe/Madrid')).toBe('Europe/Madrid');
    expect(storedTimeZoneOf(null)).toBe('UTC');
  });

  it('start a session on a host where the place is unknown', () => {
    expect(storedPlaceOf('claude-cloud')).toBe('claude-cloud');
    expect(storedPlaceOf('orbit')).toBe('host');
  });
});
