import { type BoardFilter, filingOf, type MilestoneEntity } from '@oppenheimer/frontend-consumer';
import { useCreateTask, useMilestone, useProject } from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import type { TaskStatus } from '@oppenheimer/shared/schemas/task';
import { useState } from 'react';
import { filedName } from '../lib/filed-name';

/**
 * Adding a task at a column's foot: the one column whose composer is open,
 * where the board's filter files what is typed there (`filedUnder` names it)
 * and the add itself, which leaves the composer open for the next title.
 *
 * The filter's milestone and project are read by id: the walks may stop
 * before either. A project left out is the API's Unassigned, so the add never
 * waits.
 */
export function useQuickAdd(
  filter: BoardFilter,
  milestones: readonly MilestoneEntity[],
  unassignedId: string | undefined,
) {
  const [column, setColumn] = useState<TaskStatus | null>(null);
  const create = useCreateTask({ onSuccess: () => notifySuccess('taskAdded') });
  const { data: milestone } = useMilestone(filter.milestoneId);
  const filing = filingOf(filter, milestone ? [milestone] : milestones, unassignedId);
  const { data: project } = useProject(
    filter.projectIds?.length ? (filing.projectId ?? undefined) : undefined,
  );

  return {
    column,
    open: (status: TaskStatus) => setColumn(status),
    close: () => setColumn(null),
    filedUnder: filedName(milestone, project),
    add: (title: string, status: TaskStatus) => create.mutate({ title, status, ...filing }),
    error: create.error,
    reset: create.reset,
  };
}
