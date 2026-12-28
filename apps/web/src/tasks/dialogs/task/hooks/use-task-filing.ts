import {
  type BoardFilter,
  filingOf,
  type MilestoneEntity,
  type ProjectEntity,
  type TaskEntity,
} from '@oppenheimer/frontend-consumer';
import { useMilestone, useProject, useProjectsBySlugs } from '@oppenheimer/frontend-consumer/react';
import { UNASSIGNED_SLUG } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useFormGate } from '../../../hooks/use-form-gate';
import { useMilestoneFieldSearch } from './use-milestone-field-search';

/**
 * Where the task is filed: the project and milestone the form starts on
 * (`filing`, for a new task the board's filter's, else Unassigned), and the
 * ones its two fields offer. `projects` and `milestones` are walks that may
 * stop before any of these, so each is read by id past them.
 *
 * The form waits for the reads it needs, and once drawn it stays
 * (`useFormGate`). One that failed before that is said instead, since the form
 * would be drawn filed elsewhere.
 */
export function useTaskFiling({
  taskId,
  task,
  filter,
  projects,
  milestones,
}: {
  taskId: string | undefined;
  task: TaskEntity | null | undefined;
  filter: BoardFilter;
  projects: readonly ProjectEntity[];
  milestones: readonly MilestoneEntity[];
}) {
  const { t } = useTranslation();
  // The task's milestone, or for a new task the one the board is filtered to.
  const wanted = taskId ? (task?.milestoneId ?? undefined) : filter.milestoneId;
  const filedUnder = useMilestone(wanted);
  const walked = wanted !== undefined && milestones.some((row) => row.id === wanted);
  const offered = filedUnder.data && !walked ? [...milestones, filedUnder.data] : milestones;
  const startsIn = task?.projectId ?? filedUnder.data?.projectId ?? filter.projectIds?.[0];
  const filedInRead = useProject(startsIn);
  const filedIn = filedInRead.data;
  // A new task with no filter files under Unassigned, the oldest project, so the walk of the
  // projects (newest first) may stop before it: read it by its address name then.
  const walkedUnassigned = projects.find((row) => row.isUnassigned);
  const needsUnassigned = !taskId && !wanted && !filter.projectIds?.length && !walkedUnassigned;
  const unassignedRead = useProjectsBySlugs(needsUnassigned ? [UNASSIGNED_SLUG] : []);
  const readUnassigned = unassignedRead.isPlaceholderData
    ? undefined
    : unassignedRead.data?.find((row) => row.isUnassigned);
  // The Milestone field searches the API within the project the form starts on.
  const milestoneSearch = useMilestoneFieldSearch(
    startsIn ?? (walkedUnassigned ?? readUnassigned)?.id,
  );

  const reads = [
    {
      needed: wanted !== undefined && !walked && !filedUnder.data,
      pending: filedUnder.isPending,
      read: filedUnder,
    },
    {
      needed: needsUnassigned && !readUnassigned,
      pending: unassignedRead.isFetching,
      read: unassignedRead,
    },
    {
      // Until it is read, the field could not name it.
      needed:
        startsIn !== undefined &&
        filedIn === undefined &&
        !projects.some((row) => row.id === startsIn),
      pending: filedInRead.isPending,
      read: filedInRead,
    },
  ];
  // A task that is gone has no form to keep.
  const gate = useFormGate(reads, !taskId || Boolean(task));

  // Unassigned may also be the project the form starts on, read by id past the walk.
  const unassigned =
    walkedUnassigned ?? readUnassigned ?? (filedIn?.isUnassigned ? filedIn : undefined);
  const choices = [
    ...(unassigned ? [{ id: unassigned.id, name: t('tasks.sidebar.unassigned') }] : []),
    ...projects.filter((row) => !row.isUnassigned),
    ...(filedIn && !filedIn.isUnassigned && !projects.some((row) => row.id === filedIn.id)
      ? [filedIn]
      : []),
  ];

  return {
    ...gate,
    filing: filingOf(filter, offered, unassigned?.id),
    projects: choices,
    milestones: offered,
    milestoneSearch,
  };
}
