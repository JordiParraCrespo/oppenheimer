import { CALENDAR_RANGE_MAX_DAYS } from '@oppenheimer/shared';
import { calendarDaysCovered } from '@oppenheimer/shared/time';

/** Whether one read may cover the range: forwards, and no wider than a month view needs. */
export function isReadableRange(from: string, to: string): boolean {
  const days = calendarDaysCovered(from, to);
  return days >= 1 && days <= CALENDAR_RANGE_MAX_DAYS;
}

/** An event's times fit its day: all day with none, or a start and a later end. */
export function timesFitTheDay(times: {
  allDay: boolean;
  startTime: string | null;
  endTime: string | null;
}): boolean {
  if (times.allDay) return true;
  return Boolean(times.startTime && times.endTime && times.endTime > times.startTime);
}
