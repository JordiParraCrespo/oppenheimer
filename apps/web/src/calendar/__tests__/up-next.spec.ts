import { describe, expect, it } from 'vitest';
import type { CalendarItem } from '../screens/calendar/lib/calendar-items';
import { upNext } from '../screens/calendar/lib/up-next';

const item = (key: string, day: string, time: string | null, more: Partial<CalendarItem> = {}) =>
  ({
    key,
    layer: 'events',
    id: key,
    day,
    time,
    end: time ? `${time.slice(0, 2)}:59` : null,
    title: key,
    url: null,
    ...more,
  }) as CalendarItem;

describe('what the rail lists next', () => {
  it('keeps what is still on today, soonest first, and drops what has ended', () => {
    // An ended meeting listed as "up next" would send the reader to a room that is empty.
    const items = [
      item('later', '2026-12-09', '09:00'),
      item('ended', '2026-12-07', '08:00'),
      item('running', '2026-12-07', '10:00'),
      item('all-day', '2026-12-07', null),
    ];
    expect(upNext(items, '2026-12-07', '10:30').map((i) => i.key)).toEqual([
      'all-day',
      'running',
      'later',
    ]);
  });

  it('leaves out a done task and anything before today, and stops at the count', () => {
    const items = [
      item('done', '2026-12-08', '09:00', { layer: 'tasks', done: true }),
      item('yesterday', '2026-12-06', '09:00'),
      item('a', '2026-12-08', '09:00'),
      item('b', '2026-12-08', '10:00'),
      item('c', '2026-12-10', '09:00'),
    ];
    expect(upNext(items, '2026-12-07', '00:00', 2).map((i) => i.key)).toEqual(['a', 'b']);
  });
});
