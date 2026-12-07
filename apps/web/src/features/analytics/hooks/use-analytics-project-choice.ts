import { useProjects } from '@oppenheimer/frontend-consumer/react';
import { useEffect } from 'react';
import { useAnalyticsProject } from './use-analytics-project';

/**
 * What the project picker offers and holds: the workspace's projects (read on
 * their own, so the tab never waits for them) and the project in the
 * address, once the list says it still exists.
 *
 * A project the list does not hold (archived, deleted, a link from another
 * workspace) is dropped from the address once the list answers, so the tab
 * counts every project rather than failing on one nobody can pick. While the
 * list loads, or when it failed, the address is left alone.
 */
export function useAnalyticsProjectChoice() {
  const { projectId, setProject } = useAnalyticsProject();
  const { data: projects, isError } = useProjects();
  const gone =
    projectId !== undefined &&
    projects !== undefined &&
    !projects.some((row) => row.id === projectId);

  // Synchronises the router's address with the project list: Back should not
  // return to a project that is gone, hence `replace`.
  useEffect(() => {
    if (gone) void setProject(undefined, { replace: true });
  }, [gone, setProject]);

  return {
    projects,
    failed: isError,
    projectId: gone ? undefined : projectId,
    setProject: (next: string | undefined) => void setProject(next),
  };
}
