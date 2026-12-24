import type { CalendarEventEntity, CalendarEventInput } from '@oppenheimer/frontend-consumer';
import { changedFields } from '@oppenheimer/frontend-web';

/** What the event form starts from for a saved event: the fields it edits. */
export function eventValues(event: CalendarEventEntity) {
  return {
    title: event.title,
    notes: event.notes,
    date: event.date,
    allDay: event.allDay,
    startTime: event.startTime,
    endTime: event.endTime,
    busy: event.busy,
  };
}

/**
 * What Save sends for a saved event: only the fields that differ from
 * `saved`, which the untouched ones follow. Its hours (all day, the start
 * and the end) are one setting: a new end beside a start somebody else moved
 * would be a slot nobody chose, or one the API refuses.
 */
export function eventChangesOf(
  saved: CalendarEventEntity,
  values: CalendarEventInput,
): Partial<CalendarEventInput> {
  const changes = changedFields<CalendarEventInput>(eventValues(saved), values);
  const { allDay, startTime, endTime } = values;
  return 'allDay' in changes || 'startTime' in changes || 'endTime' in changes
    ? { ...changes, allDay, startTime, endTime }
    : changes;
}
