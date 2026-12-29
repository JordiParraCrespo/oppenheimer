import { type BoardFilter } from '@oppenheimer/frontend-consumer';
import { useProjectsBySlugs } from '@oppenheimer/frontend-consumer/react';
import { projectIdsOfSlugs, projectSlugsOf } from '@oppenheimer/frontend-web';
import { getRouteApi } from '@tanstack/react-router';
import { useMemo } from 'react';

const board = getRouteApi('/_authenticated/plan/');

/**
 * What the board's address narrows it to, as ids: the projects' slugs turned
 * into their ids, and the milestone. A slug no project has narrows to nothing
 * rather than everything, so a stale link does not pretend to be All projects.
 * The same filter is the same object, so the columns' reads can defer it.
 */
export function useBoardFilter(): BoardFilter {
  const { project, milestone } = board.useSearch();
  const slugs = projectSlugsOf(project);
  const { data: projectIds } = useProjectsBySlugs(slugs, {
    select: (rows) => projectIdsOfSlugs(slugs, rows),
  });
  // Until the projects load, a narrowed board shows nothing rather than everything.
  // allow(failure-drawn-as-empty): PlanFilters says when this read fails, with Retry.
  const ids = slugs.length ? (projectIds ?? []).join(',') : undefined;
  return useMemo(
    () => ({
      projectIds: ids === undefined ? undefined : ids.split(',').filter(Boolean),
      milestoneId: milestone,
    }),
    [ids, milestone],
  );
}
