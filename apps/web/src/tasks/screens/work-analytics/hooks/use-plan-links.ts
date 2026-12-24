import { useSuspenseProjects } from '@oppenheimer/frontend-consumer/react';

/** Plan's board narrowed to a project, and to one of its milestones. */
export interface PlanSearch {
  project?: string;
  milestone?: string;
}

export interface PlanLinks {
  /** The project's name; `undefined` for one this workspace no longer has. */
  nameOf: (projectId: string) => string | undefined;
  /** The board's address for the project (by its slug, as the board reads it) and milestone. */
  searchOf: (projectId: string, milestoneId?: string) => PlanSearch;
}

/** Names and board addresses for the projects an analytics row counts. */
export function usePlanLinks(): PlanLinks {
  // A refetch that fails is not drawn here: the names it last read stay, and the screen's own read says it failed.
  const projects = useSuspenseProjects(
    (list) =>
      new Map(
        list.map((project) => [
          project.id,
          { name: project.name, param: project.isUnassigned ? 'unassigned' : project.slug },
        ]),
      ),
  ).data;
  return {
    nameOf: (projectId) => projects.get(projectId)?.name,
    searchOf: (projectId, milestoneId) => ({
      project: projects.get(projectId)?.param,
      ...(milestoneId ? { milestone: milestoneId } : {}),
    }),
  };
}
