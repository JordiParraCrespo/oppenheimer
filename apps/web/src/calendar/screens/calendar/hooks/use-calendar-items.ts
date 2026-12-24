import {
  useCalendarEvents,
  useGoogleCalendarConnections,
  useGoogleCalendarEvents,
  useScheduledAutomations,
  useTaskWalk,
} from '@oppenheimer/frontend-consumer/react';
import { getRouteApi } from '@tanstack/react-router';
import { useCalendarView } from '../../../hooks/use-calendar-view';
import { hiddenLayers, inProjects, inScope } from '../../../lib/calendar-search';
import {
  automationItems,
  type CalendarItem,
  eventItems,
  googleItems,
  taskItems,
} from '../lib/calendar-items';
import { useCalendarScope } from './use-calendar-scope';

const calendar = getRouteApi('/_authenticated/plan/calendar');

/**
 * Everything the layers that are on put on the view's days — personal
 * events, Google's (each in its account's colour), tasks due and scheduled
 * automation runs, narrowed by the filter row — each shown layer's failure
 * (and, for the tasks and the runs, a walk that stopped short)
 * (a layer switched off cannot block the others; Google's includes failing
 * to list its accounts, since then its events were never read), and whether a read for a
 * layer that is on is still on its way (a failed read has finished). `over`
 * reads another span than the view's (the rail's month, what comes next).
 */
export function useCalendarItems(over?: { from: string; to: string }) {
  const { off } = calendar.useSearch();
  const scope = useCalendarScope();
  const view = useCalendarView();
  const range = over ?? view.range;
  const hidden = hiddenLayers(off);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const events = useCalendarEvents(range);
  const accounts = useGoogleCalendarConnections();
  const connections = accounts.data ?? [];
  const googleOn = !hidden.has('google') && connections.some((connection) => connection.isActive);
  const google = useGoogleCalendarEvents(range, timeZone, googleOn);
  // The tasks due on the span's days, asked of the API by that window.
  const tasks = useTaskWalk(
    { dueFrom: range.from, dueTo: range.to },
    {
      select: (walk) => ({
        items: taskItems(inScope(walk.tasks, scope), range.from, range.to),
        stoppedShort: walk.stoppedShort,
      }),
    },
  );
  const automations = useScheduledAutomations((walk) => ({
    items: automationItems(inProjects(walk.items, scope.projectIds), range.from, range.to),
    stoppedShort: walk.stoppedShort,
  }));

  const items: CalendarItem[] = [
    ...(hidden.has('events') ? [] : eventItems(events.data ?? [], 'events')),
    ...(hidden.has('google') ? [] : googleItems(google.data?.events ?? [], connections)),
    ...(hidden.has('tasks') ? [] : (tasks.data?.items ?? [])),
    ...(hidden.has('automations') ? [] : (automations.data?.items ?? [])),
  ];
  return {
    items,
    eventsError: hidden.has('events') ? null : events.error,
    googleError: hidden.has('google') ? null : (google.error ?? accounts.error),
    tasksError: hidden.has('tasks') ? null : tasks.error,
    /** Not every task due in the span could be read: the ones drawn are some of them. */
    tasksShort: hidden.has('tasks') ? null : (tasks.data?.stoppedShort ?? null),
    automationsError: hidden.has('automations') ? null : automations.error,
    /** Not every scheduled automation could be read: the runs drawn are some of them. */
    automationsShort: hidden.has('automations') ? null : (automations.data?.stoppedShort ?? null),
    pending:
      (!hidden.has('events') && events.isPending) ||
      (!hidden.has('google') && accounts.isPending) ||
      (googleOn && google.isPending) ||
      (!hidden.has('tasks') && tasks.isPending) ||
      (!hidden.has('automations') && automations.isPending),
  };
}
