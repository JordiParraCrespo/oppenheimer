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
import { automationItems, taskItems } from '../lib/calendar-items';
import { useCalendarScope } from './use-calendar-scope';

const calendar = getRouteApi('/_authenticated/plan/calendar');

/**
 * The header's line under the title (the `Tasks` frame): meetings (personal
 * and Google's), tasks due and automation runs on the view's own days, as
 * the calendar shows them: a kind switched off counts nothing, and tasks and
 * runs are narrowed as the filter row narrows them. The same reads the view
 * draws from, so they cost nothing more. `dueShort` says the tasks' read
 * stopped before its last page, so the tasks due are at least `due`, and
 * `runsShort` the same of the scheduled automations' read and `runs` (the
 * view says so above the grid). Undefined until the view's own events have
 * arrived.
 */
export function useViewCounts() {
  const { off } = calendar.useSearch();
  const hidden = hiddenLayers(off);
  const scope = useCalendarScope();
  const { range, inView } = useCalendarView();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { data: events } = useCalendarEvents(range);
  const { data: connections = [] } = useGoogleCalendarConnections();
  const google = useGoogleCalendarEvents(
    range,
    timeZone,
    !hidden.has('google') && connections.some((connection) => connection.isActive),
  );
  const { data: due } = useTaskWalk(
    { dueFrom: range.from, dueTo: range.to },
    {
      select: (walk) => ({
        count: taskItems(inScope(walk.tasks, scope), range.from, range.to).filter((item) =>
          inView(item.day),
        ).length,
        short: walk.stoppedShort !== null,
      }),
    },
  );
  const { data: runs } = useScheduledAutomations((walk) => ({
    count: automationItems(inProjects(walk.items, scope.projectIds), range.from, range.to).filter(
      (item) => inView(item.day),
    ).length,
    short: walk.stoppedShort !== null,
  }));
  if (!events) return undefined;
  const meetings = [
    ...(hidden.has('events') ? [] : events),
    ...(hidden.has('google') ? [] : (google.data?.events ?? [])),
  ].filter((event) => inView(event.date)).length;
  return {
    meetings,
    due: hidden.has('tasks') ? 0 : (due?.count ?? 0),
    dueShort: !hidden.has('tasks') && Boolean(due?.short),
    runs: hidden.has('automations') ? 0 : (runs?.count ?? 0),
    runsShort: !hidden.has('automations') && Boolean(runs?.short),
  };
}
