import {
  useArtifacts,
  useMilestoneOptions,
  useProjectOptions,
  useTaskCounts,
} from '@oppenheimer/frontend-consumer/react';
import { useToday } from '../../hooks/use-today';
import { useTodoCounts } from '../../hooks/use-todo-counts';
import type { PlanNavId } from '../../lib/plan-nav-order';
import { atLeast } from '../../lib/todo';
import { useTodayEventCount } from './use-today-event-count';

/**
 * The number beside each of Plan's views, undefined until it is read: Tasks'
 * open count, what is left on today's TODO (an agent's tasks are not),
 * how many milestones there are, today's events, how many projects the
 * workspace holds, and the pages the bots published, not asked for while the
 * artifacts flag is off.
 */
export function usePlanNavCounts({
  artifactsOn,
}: {
  artifactsOn: boolean;
}): Record<PlanNavId, number | string | undefined> {
  const today = useToday();
  const { data: tasks } = useTaskCounts({}, today, { select: (counts) => counts.open });
  const todo = useTodoCounts(today, { today, overdue: true });
  // The API's counts, whatever the workspace holds: one small page asks each.
  const milestones = useMilestoneOptions().data?.total;
  const calendar = useTodayEventCount();
  const projects = useProjectOptions().data?.total;
  const { data: artifacts } = useArtifacts({
    select: (rows) => rows.length,
    enabled: artifactsOn,
  });
  return {
    tasks,
    todo: todo && atLeast(todo.left, todo.short),
    milestones,
    calendar,
    projects,
    artifacts,
  };
}
