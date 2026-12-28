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
import { useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { useDragLabels } from '@oppenheimer/frontend-web';
import { Link, useMatchRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { isPlanNavId, PLAN_VIEW_PATHS, type PlanNavId, planViewShown } from '../lib/plan-nav-order';
import { usePlanNavCounts } from './hooks/use-plan-nav-counts';
import { PLAN_NAV_GROUP, usePlanNavOrder } from './hooks/use-plan-nav-order';

/**
 * Each view's name and glyph, for its row and the copy a drag lifts, and
 * where it goes, with whether a route under it keeps it lit. A new view is a
 * row here and its count in `usePlanNavCounts`.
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
 * The head of Plan's sidebar: Tasks, TODO, Milestones, Calendar, Projects
 * and Artifacts (left out while its flag is off), each with its count
 * (`usePlanNavCounts`). The calendar puts its layers and accounts under it.
 *
 * The reader drags the views into their own order, as the rail's items do;
 * a press still opens the view, and the order is kept on this device
 * (`usePlanNavOrder`). The nav carries its own `DragProvider`.
 */
export function PlanNav() {
  const { t } = useTranslation();
  const artifactsOn = useFeatureFlag('artifacts');
  const counts = usePlanNavCounts({ artifactsOn });
  const matchRoute = useMatchRoute();
  const dragLabels = useDragLabels();
  const { order, handlers } = usePlanNavOrder();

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
