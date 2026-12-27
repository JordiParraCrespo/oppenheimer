import {
  useProject,
  useProjectPicker,
  useProjects,
  useProjectsStoppedShort,
} from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';
import { useAnalyticsProject } from '../../../hooks/use-analytics-project';

/**
 * What the project picker offers and holds: the API's first matches for what
 * is typed (`picker`, read on their own, so the tab never waits for them),
 * the project in the address, read by its id so it is named whatever page it
 * is on, and whether the workspace still has it.
 *
 * A project the workspace's list does not hold (archived, deleted, a link
 * from another workspace) is `gone` once the whole list has answered: the
 * picker drops it from the address, so the tab counts every project rather
 * than failing on one nobody can pick. While the list loads, when it failed,
 * or when it stopped short of the last page, it is not gone.
 */
export function useAnalyticsProjectChoice() {
  const { projectId, setProject } = useAnalyticsProject();
  const { t } = useTranslation();
  const { data: projects } = useProjects();
  const whole = useProjectsStoppedShort() === null;
  const picker = useProjectPicker(t('analytics.project.none'));
  const picked = useProject(projectId);
  const gone =
    projectId !== undefined &&
    projects !== undefined &&
    whole &&
    !projects.some((row) => row.id === projectId);

  return {
    picker,
    /** The project in the address, once read. */
    picked: gone ? undefined : picked.data,
    /** The read of the project in the address failed. */
    pickedFailed: picked.isError,
    /** Reads the project in the address again, after it failed. */
    retryPicked: () => void picked.refetch(),
    projectId: gone ? undefined : projectId,
    /** The project in the address is not one of the workspace's. */
    gone,
    setProject: (next: string | undefined) => void setProject(next),
  };
}
