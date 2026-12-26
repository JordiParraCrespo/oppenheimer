import { useMilestone, useProject, useProjects } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';
import { useFormGate } from '../../../hooks/use-form-gate';

/**
 * What the milestone form opens on: the milestone edited, read by id since it
 * may be past any page a list holds, and the projects its field names, with
 * the one it starts on read by id past the walk of every project.
 *
 * The form waits for both: drawn without the milestone it would be a New
 * milestone, and without a project past the walk the field would say Choose
 * project over the id it saves. Once drawn it stays (`useFormGate`).
 */
export function useMilestoneReads(milestoneId: string | undefined, projectId: string | undefined) {
  const { t } = useTranslation();
  const milestoneRead = useMilestone(milestoneId);
  const milestone = milestoneRead.data;
  const nameOf = (row: { id: string; name: string; isUnassigned: boolean }) => ({
    id: row.id,
    name: row.isUnassigned ? t('tasks.sidebar.unassigned') : row.name,
  });
  const { data: walked } = useProjects({ select: (rows) => rows.map(nameOf) });
  const startsOn = milestone?.projectId ?? projectId;
  const pickedRead = useProject(startsOn);
  const picked = pickedRead.data;
  const gate = useFormGate([
    {
      needed: milestoneId !== undefined && milestone === undefined,
      pending: milestoneRead.isPending,
      read: milestoneRead,
    },
    {
      needed:
        startsOn !== undefined &&
        walked !== undefined &&
        !walked.some((row) => row.id === startsOn) &&
        picked === undefined,
      pending: pickedRead.isPending,
      read: pickedRead,
    },
  ]);
  const projects =
    picked && walked && !walked.some((row) => row.id === picked.id)
      ? [...walked, nameOf(picked)]
      : walked;

  return { ...gate, milestone, projects };
}
