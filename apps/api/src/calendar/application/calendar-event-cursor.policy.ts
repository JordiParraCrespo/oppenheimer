import { listCursorOf } from '@oppenheimer/backend-ddd';

/** A day and, unless the event takes all of it, a start: `2026-12-22 09:30`, `2026-12-22 `. */
const AGENDA_KEY = /^\d{4}-\d{2}-\d{2} (?:\d{2}:\d{2})?$/;

const isAgendaKey = (key: string) => AGENDA_KEY.test(key);

/** Where a walk down the agenda stands: the last event’s day and start, and its id. */
export const calendarEventCursor = listCursorOf('calendar-events', { key: isAgendaKey });
