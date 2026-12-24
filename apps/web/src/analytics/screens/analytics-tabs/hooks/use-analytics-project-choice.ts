import {
  useProject,
  useProjectPicker,
  useProjects,
  useProjectsStoppedShort,
} from '@oppenheimer/frontend-consumer/react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAnalyticsProject } from '../../../hooks/use-analytics-project';

/**
 * What the project picker offers and holds: the API's first matches for what
 * is typed (`picker`, read on their own, so the tab never waits for them),
 * the project in the address, read by its id so it is named whatever page it
 * is on, and whether the workspace still has it.
 *
 * A project the workspace's list does not hold (archived, deleted, a link
 * from another workspace) is dropped from the address once the whole list
 * has answered, so the tab counts every project rather than failing on one
 * nobody can pick. While the list loads, when it failed, or when it stopped
 * short of the last page, the address is left alone.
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

  // Synchronises the router's address with the project list: Back should not
  // return to a project that is gone, hence `replace`.
  useEffect(() => {
    if (gone) void setProject(undefined, { replace: true });
  }, [gone, setProject]);

  return {
    picker,
    /** The project in the address, once read. */
    picked: gone ? undefined : picked.data,
    /** The read of the project in the address failed. */
    pickedFailed: picked.isError,
    /** Reads the project in the address again, after it failed. */
    retryPicked: () => void picked.refetch(),
    projectId: gone ? undefined : projectId,
    setProject: (next: string | undefined) => void setProject(next),
  };
}
