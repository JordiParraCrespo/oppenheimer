import { describe, expect, it } from 'vitest';
import { listTasksQuerySchema } from '../task.schema';

const day = { todoDay: '2026-12-19', today: '2026-12-19' };

// To do's day is bounded in Postgres with `AT TIME ZONE`, which reads an
// offset such as `+05:30` as POSIX, its sign flipped: the day would be read
// ten hours off. What breaks this is an offset let through because `Intl`
// accepts it.
describe('the To do day’s zone', () => {
  it('takes an IANA name', () => {
    for (const timeZone of ['Europe/Madrid', 'UTC', 'Asia/Kolkata', 'Etc/GMT+5']) {
      expect(listTasksQuerySchema.safeParse({ ...day, timeZone }).success).toBe(true);
    }
  });

  it('refuses an offset, which Postgres would read with its sign flipped', () => {
    for (const timeZone of ['+05:30', '-0300', 'UTC+5', 'GMT-03:00']) {
      expect(listTasksQuerySchema.safeParse({ ...day, timeZone }).success).toBe(false);
    }
  });
});
