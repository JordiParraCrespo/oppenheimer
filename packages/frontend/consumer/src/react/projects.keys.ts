'use client';

/** A search of the projects: the settled term, and whether Unassigned's label matched it. */
export interface ProjectSearch {
  term: string;
  unassigned: boolean;
}

export const projectsKeys = {
  all: ['projects'] as const,
  /** Every read of the list, so a change to one project refreshes each. */
  lists: () => [...projectsKeys.all, 'list'] as const,
  /** Every project, walked a page at a time to a bound. */
  list: () => [...projectsKeys.lists(), 'every'] as const,
  /** A picker's first matches for a search. */
  options: (search: ProjectSearch) => [...projectsKeys.lists(), 'options', search] as const,
  /** The projects a view's address picks, by their slugs (sorted, each once). */
  bySlugs: (slugs: readonly string[]) => [...projectsKeys.lists(), 'slugs', slugs] as const,
  /** Projects a read names by id, past the walk (sorted, each once). */
  byIds: (ids: readonly string[]) => [...projectsKeys.lists(), 'ids', ids] as const,
  /** The projects screen's pages under a search. */
  feed: (search: ProjectSearch) => [...projectsKeys.lists(), 'feed', search] as const,
  details: () => [...projectsKeys.all, 'detail'] as const,
  detail: (id: string | undefined) => [...projectsKeys.details(), id] as const,
};
