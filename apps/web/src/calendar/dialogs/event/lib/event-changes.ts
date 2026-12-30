import type { CalendarEventEntity, CalendarEventInput } from '@oppenheimer/frontend-consumer';
import { changedFields } from '@oppenheimer/frontend-web';

/** An event's hours, one setting: all day, or a start and its end. An edit to one keeps all three. */
export const EVENT_HOURS = ['allDay', 'startTime', 'endTime'] as const;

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
 * `saved`, which the untouched ones follow. Its hours go together: a new end beside a start somebody else moved
 * would be a slot nobody chose, or one the API refuses.
 */
export function eventChangesOf(
  saved: CalendarEventEntity,
  values: CalendarEventInput,
): Partial<CalendarEventInput> {
  const changes = changedFields<CalendarEventInput>(eventValues(saved), values);
  if (!EVENT_HOURS.some((name) => name in changes)) return changes;
  return {
    ...changes,
    ...Object.fromEntries(EVENT_HOURS.map((name) => [name, values[name]])),
  };
}
