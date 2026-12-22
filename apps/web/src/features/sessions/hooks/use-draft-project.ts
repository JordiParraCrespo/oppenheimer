import type { ProjectEntity } from '@oppenheimer/frontend-consumer';
import {
  useProject,
  useProjects,
  useProjectsStoppedShort,
} from '@oppenheimer/frontend-consumer/react';

/**
 * The project the draft's pick `id` names, as New session shows it.
 *
 * `held` is the pick, or null for a remembered project the workspace no longer
 * has. That is known only once the walk of every project answered whole: one
 * that stopped short knows nothing of a project past it, and the pick is kept,
 * named by its own read (`read`). `filed` is the project a session is filed
 * under: null while neither read has answered, and for Unassigned, which a
 * visit from before a project was required may have remembered. An unread pick
 * could be Unassigned, so it does not count until it is read.
 */
export function useDraftProject(id: string | null) {
  const projects = useProjects();
  const whole = useProjectsStoppedShort() === null;
  const walked = projects.data?.find((project) => project.id === id);
  const gone = id !== null && projects.data !== undefined && whole && !walked;
  const held = gone ? null : id;
  const read = useProject(held ?? undefined);
  const project: ProjectEntity | undefined = walked ?? read.data;
  return {
    held: project?.isUnassigned ? null : held,
    read,
    filed: held !== null && project && !project.isUnassigned ? project : null,
  };
}
