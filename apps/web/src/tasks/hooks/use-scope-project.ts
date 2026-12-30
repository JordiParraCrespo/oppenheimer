import { useProjectsBySlugs } from '@oppenheimer/frontend-consumer/react';
import { projectIdsOfSlugs, projectSlugsOf } from '@oppenheimer/frontend-web';
import { useRouterState } from '@tanstack/react-router';

/**
 * The projects the Plan view in the address is narrowed to: their slugs from
 * `?project=` and the ids of the projects they name (absent for All
 * projects; empty when none of them exists). Read from the location rather than one route, so the
 * sidebar and every Plan view ask the same way.
 */
export function useScopeProject(): { slugs: string[]; projectIds?: readonly string[] } {
  const param = useRouterState({
    select: (state) => (state.location.search as { project?: unknown }).project,
  });
  const slugs = projectSlugsOf(typeof param === 'string' ? param : undefined);
  const { data: projectIds } = useProjectsBySlugs(slugs, {
    select: (rows) => projectIdsOfSlugs(slugs, rows),
  });
  // allow(failure-drawn-as-empty): PlanFilters says when this read fails, with Retry.
  return { slugs, projectIds: slugs.length ? (projectIds ?? []) : undefined };
}
