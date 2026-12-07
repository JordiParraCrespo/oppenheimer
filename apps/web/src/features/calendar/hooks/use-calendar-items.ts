import {
  useAutomations,
  useCalendarEvents,
  useGoogleCalendarConnections,
  useGoogleCalendarEvents,
  useTasks,
} from '@oppenheimer/frontend-consumer/react';
import { getRouteApi } from '@tanstack/react-router';
import {
  automationItems,
  type CalendarItem,
  eventItems,
  googleItems,
  taskItems,
} from '../lib/calendar-items';
import { hiddenLayers, inProjects, inScope } from '../lib/calendar-search';
import { useCalendarScope } from './use-calendar-scope';
import { useCalendarView } from './use-calendar-view';

const calendar = getRouteApi('/_authenticated/plan/calendar');

/**
 * Everything the layers that are on put on the view's days — personal
 * events, Google's (each in its account's colour), tasks due and scheduled
 * automation runs, narrowed by the filter row — the two reads whose failure the view says, and
 * whether any read is still on its way. `over` reads another span than the view's (the
 * rail's month, what comes next).
 */
export function useCalendarItems(over?: { from: string; to: string }) {
  const { off } = calendar.useSearch();
  const scope = useCalendarScope();
  const view = useCalendarView();
  const range = over ?? view.range;
  const hidden = hiddenLayers(off);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const events = useCalendarEvents(range);
  const { data: connections = [] } = useGoogleCalendarConnections();
  const googleOn = !hidden.has('google') && connections.some((connection) => connection.isActive);
  const google = useGoogleCalendarEvents(range, timeZone, googleOn);
  const { data: tasks } = useTasks({
    select: (rows) => taskItems(inScope(rows, scope), range.from, range.to),
  });
  const { data: automations } = useAutomations({
    select: (rows) => automationItems(inProjects(rows, scope.projectIds), range.from, range.to),
  });

  const items: CalendarItem[] = [
    ...(hidden.has('events') ? [] : eventItems(events.data ?? [], 'events')),
    ...(hidden.has('google') ? [] : googleItems(google.data?.events ?? [], connections)),
    ...(hidden.has('tasks') ? [] : (tasks ?? [])),
    ...(hidden.has('automations') ? [] : (automations ?? [])),
  ];
  return {
    items,
    eventsError: events.error,
    googleError: google.error,
    pending: events.isPending || (googleOn && google.isPending) || !tasks || !automations,
  };
}
