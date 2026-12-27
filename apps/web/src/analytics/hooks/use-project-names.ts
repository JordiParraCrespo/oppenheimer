import { useProjects } from '@oppenheimer/frontend-consumer/react';

/** The projects' names, for a table that holds their ids: undefined until the list answers, and what to say and do when it could not be read. */
export function useProjectNames() {
  const { data, error, refetch } = useProjects({
    select: (list) => new Map(list.map((project) => [project.id, project.name])),
  });
  return { names: data, error, retry: () => void refetch() };
}
