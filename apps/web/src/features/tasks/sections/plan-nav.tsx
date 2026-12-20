import {
  DragProvider,
  MilestoneGlyph,
  RoutineItem,
  SortableGroup,
  SortableRoutineItem,
} from '@oppenheimer/design-system-web';
import {
  CalendarDays,
  CircleCheck,
  FileStack,
  Folder,
  Sun,
} from '@oppenheimer/design-system-web/icons';
import {
  useArtifacts,
  useMilestones,
  useProjectOptions,
  useTaskCounts,
} from '@oppenheimer/frontend-consumer/react';
import { useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { useDragLabels } from '@oppenheimer/frontend-web';
import { Link, useMatchRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PLAN_NAV_GROUP, usePlanNavOrder } from '../hooks/use-plan-nav-order';
import { useToday } from '../hooks/use-today';
import { useTodayEventCount } from '../hooks/use-today-event-count';
import { useTodoCounts } from '../hooks/use-todo-counts';
import { isPlanNavId, PLAN_VIEW_PATHS, type PlanNavId, planViewShown } from '../lib/plan-nav-order';
import { atLeast } from '../lib/todo';

/**
 * Each view's name and glyph, for its row and the copy a drag lifts, and
 * where it goes, with whether a route under it keeps it lit. A new view is a
 * row here and its count below.
 */
const VIEWS = {
  tasks: {
    labelKey: 'tasks.nav.tasks',
    icon: <CircleCheck />,
    route: { to: PLAN_VIEW_PATHS.tasks, fuzzy: false },
  },
  todo: {
    labelKey: 'tasks.nav.todo',
    icon: <Sun />,
    route: { to: PLAN_VIEW_PATHS.todo, fuzzy: false },
  },
  milestones: {
    labelKey: 'tasks.nav.milestones',
    icon: <MilestoneGlyph />,
    route: { to: PLAN_VIEW_PATHS.milestones, fuzzy: true },
  },
  calendar: {
    labelKey: 'tasks.nav.calendar',
    icon: <CalendarDays />,
    route: { to: PLAN_VIEW_PATHS.calendar, fuzzy: true },
  },
  projects: {
    labelKey: 'tasks.nav.projects',
    icon: <Folder />,
    route: { to: PLAN_VIEW_PATHS.projects, fuzzy: true },
  },
  artifacts: {
    labelKey: 'tasks.nav.artifacts',
    icon: <FileStack />,
    route: { to: PLAN_VIEW_PATHS.artifacts, fuzzy: true },
  },
} as const satisfies Record<
  PlanNavId,
  { labelKey: string; icon: ReactNode; route: { to: string; fuzzy: boolean } }
>;

/**
 * The head of Plan's sidebar: Tasks with the open count, TODO with
 * what is left on today's list (an agent's tasks are not), Milestones
 * with how many there are, Calendar with today's events, Projects with
 * how many the workspace holds, and Artifacts with the pages the bots
 * published, left out while its flag is off. The calendar puts its layers
 * and accounts under it.
 *
 * The reader drags the views into their own order, as the rail's items do;
 * a press still opens the view, and the order is kept on this device
 * (`usePlanNavOrder`). The nav carries its own `DragProvider`.
 */
export function PlanNav() {
  const { t } = useTranslation();
  const today = useToday();
  const { data: open } = useTaskCounts({}, today, { select: (counts) => counts.open });
  const todoToday = useTodoCounts(today, { today, overdue: true });
  const { data: milestones } = useMilestones({ select: (rows) => rows.length });
  const todayEvents = useTodayEventCount();
  // The API's count, whatever the workspace holds: one small page asks it.
  const projects = useProjectOptions().data?.total;
  const artifactsOn = useFeatureFlag('artifacts');
  const { data: artifacts } = useArtifacts({
    select: (rows) => rows.length,
    enabled: artifactsOn,
  });
  const matchRoute = useMatchRoute();
  const dragLabels = useDragLabels();
  const { order, handlers } = usePlanNavOrder();
  const counts: Record<PlanNavId, number | string | undefined> = {
    tasks: open,
    todo: todoToday && atLeast(todoToday.left, todoToday.short),
    milestones,
    calendar: todayEvents,
    projects,
    artifacts,
  };

  return (
    <nav aria-label={t('tasks.nav.label')} className="px-3 pb-3">
      <DragProvider
        {...handlers}
        labels={dragLabels}
        overlay={(active) =>
          isPlanNavId(active.id) ? (
            <RoutineItem name={t(VIEWS[active.id].labelKey)} icon={VIEWS[active.id].icon} active />
          ) : null
        }
      >
        <SortableGroup
          id={PLAN_NAV_GROUP}
          items={order}
          accepts={['routine-item']}
          className="flex flex-col gap-0.5"
        >
          {order.map((id) => {
            if (!planViewShown(id, { artifactsOn })) return null;
            const { labelKey, icon, route } = VIEWS[id];
            const count = counts[id];
            return (
              <SortableRoutineItem
                key={id}
                id={id}
                name={t(labelKey)}
                icon={icon}
                meta={count === undefined ? undefined : String(count)}
                active={Boolean(matchRoute(route))}
                nativeButton={false}
                render={<Link to={route.to} />}
              />
            );
          })}
        </SortableGroup>
      </DragProvider>
    </nav>
  );
}
