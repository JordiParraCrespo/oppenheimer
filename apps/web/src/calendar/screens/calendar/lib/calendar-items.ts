import type { AgendaEntryData, CalendarAccent } from '@oppenheimer/design-system-web';
import type {
  AutomationEntity,
  CalendarEventEntity,
  GoogleCalendarConnectionEntity,
  TaskEntity,
} from '@oppenheimer/frontend-consumer';
import { todayIn } from '@oppenheimer/frontend-web';
import { nextScheduleOccurrence } from '@oppenheimer/shared/automations';
import type { CalendarLayer } from '../../../lib/calendar-search';
import { addMinutes } from '../../../lib/calendar-view';
import { accentOf } from '../../../lib/google-accounts';

/**
 * One thing on one day of the month: a personal event, a Google event, a task
 * due, or an automation's scheduled run. Times are wall-clock in the reader's
 * zone; an all-day item has none.
 */
export interface CalendarItem {
  key: string;
  layer: CalendarLayer;
  /** The id the item opens: the event, the task, the automation. */
  id: string;
  day: string;
  time: string | null;
  /** Where a timed item ends on Day and Week; null for an all-day one. */
  end: string | null;
  title: string;
  /** A Google event's page; nothing else links out. */
  url: string | null;
  done?: boolean;
  allDay?: boolean;
  /** An event that blocks time. */
  busy?: boolean;
  /** "10:00–11:00", for an event's tooltip. */
  span?: string;
  /** A Google event's account: its colour on the month, and its address in the tooltip. */
  accent?: CalendarAccent;
  account?: string;
}

/** The most runs one automation puts on a month: an hourly rule would bury the grid. */
const MAX_RUNS = 62;

/**
 * How long a task due at a time stands on the hours: a task has no length,
 * so the frame's hour. An automation run stands half an hour.
 */
const TASK_MINUTES = 60;
const RUN_MINUTES = 30;

export function eventItems(
  events: readonly CalendarEventEntity[],
  layer: 'events' | 'google',
): CalendarItem[] {
  return events.map((event) => ({
    key: `${layer}:${event.id}:${event.date}`,
    layer,
    id: event.id,
    day: event.date,
    time: event.allDay ? null : event.startTime,
    end: event.allDay ? null : event.endTime,
    title: event.title,
    url: event.url,
    allDay: event.allDay,
    busy: event.busy,
    span: event.startTime && event.endTime ? `${event.startTime}–${event.endTime}` : undefined,
  }));
}

/** Google's events, each in its account's colour, leaving out any account no longer listed. */
export function googleItems(
  events: readonly CalendarEventEntity[],
  connections: readonly GoogleCalendarConnectionEntity[],
): CalendarItem[] {
  const byId = new Map(connections.map((connection) => [connection.id, connection]));
  const shown = events.filter((event) => {
    const id = event.connectionId;
    return id !== null && byId.has(id);
  });
  return eventItems(shown, 'google').map((item, index) => {
    const connection = byId.get(shown[index].connectionId ?? '');
    return connection
      ? { ...item, accent: accentOf(connection.colorIndex), account: connection.accountEmail }
      : item;
  });
}

export function taskItems(tasks: readonly TaskEntity[], from: string, to: string): CalendarItem[] {
  return tasks.flatMap((task) =>
    task.dueDate && task.dueDate >= from && task.dueDate <= to
      ? [
          {
            key: `tasks:${task.id}`,
            layer: 'tasks' as const,
            id: task.id,
            day: task.dueDate,
            time: task.dueTime,
            end: task.dueTime ? addMinutes(task.dueTime, TASK_MINUTES) : null,
            title: task.title,
            url: null,
            done: task.isDone,
          },
        ]
      : [],
  );
}

/**
 * The scheduled runs of active automations between two days, computed here
 * from each schedule trigger's rule and zone: the API serves the rules, and
 * the same arithmetic the scheduler runs (`nextScheduleOccurrence`) places
 * them. Hourly rules are left off.
 */
export function automationItems(
  automations: readonly AutomationEntity[],
  from: string,
  to: string,
): CalendarItem[] {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T23:59:59`);
  return automations.flatMap((automation) => {
    if (automation.status === 'paused') return [];
    return automation.triggers.flatMap((trigger, index) => {
      if (trigger.source !== 'schedule' || trigger.frequency === 'hourly') return [];
      // Two schedules can fire at one instant, each a run of its own, so the
      // trigger is part of the key; one with no id goes by its place.
      const triggerKey = trigger.id ?? index;
      const items: CalendarItem[] = [];
      let after = new Date(start.getTime() - 1);
      for (let count = 0; count < MAX_RUNS; count += 1) {
        const next = nextScheduleOccurrence(trigger, after);
        if (!next || next > end) break;
        const time = `${pad(next.getHours())}:${pad(next.getMinutes())}`;
        items.push({
          key: `automations:${automation.id}:${triggerKey}:${next.getTime()}`,
          layer: 'automations',
          id: automation.id,
          day: todayIn(next.getTime()),
          time,
          end: addMinutes(time, RUN_MINUTES),
          title: automation.name,
          url: null,
        });
        after = next;
      }
      return items;
    });
  });
}

const KIND = {
  events: 'event',
  google: 'event',
  tasks: 'task',
  automations: 'automation',
} as const;

/**
 * An item as the design system's month, day and week draw it. Personal
 * events and tasks move by dragging; Google's are read-only here and an
 * automation run follows its schedule.
 */
export function toEntry(item: CalendarItem): AgendaEntryData {
  return {
    id: item.key,
    date: item.day,
    kind: KIND[item.layer],
    title: item.title,
    time: item.time ?? undefined,
    end: item.end ?? undefined,
    allDay: item.allDay,
    busy: item.busy,
    done: item.done,
    draggable: item.layer === 'events' || item.layer === 'tasks',
    tip: [item.title, item.span, item.account].filter(Boolean).join(' · ') || undefined,
    accent: item.accent,
  };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
