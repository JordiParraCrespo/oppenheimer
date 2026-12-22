'use client';

import { AppError } from '@oppenheimer/frontend-core';
import { useQuery, useSuspenseQueries, useSuspenseQuery } from '@oppenheimer/frontend-core/react';
import { PAGINATION } from '@oppenheimer/shared/constants';
import { PROJECT_SLUGS_MAX } from '@oppenheimer/shared/schemas/project';
import {
  type InfiniteData,
  keepPreviousData,
  skipToken,
  useQueryClient,
  useSuspenseInfiniteQuery,
} from '@tanstack/react-query';
import type {
  CreateProjectInput,
  ProjectEntity,
  ProjectPage,
  ProjectWalk,
  UpdateProjectInput,
} from '../modules/projects/project.entity';
import { sessionSearchOf } from '../modules/sessions/session-groups';
import { useConsumerApp } from './context';
import { useHostListQuery } from './hosts.queries';
import { loadMoreOf } from './load-more';
import { mutation } from './mutation';
import {
  PICKER_OPTIONS_LIMIT,
  type PickerRead,
  pickerReadOf,
  useSettledSearch,
} from './picker-search';
import { type ProjectSearch, projectsKeys } from './projects.keys';
import { seedDetails } from './seed-details';

/** The projects screen's page: two screens of cards, so Load more is for a long workspace. */
const FEED_PAGE_SIZE = 50;

/** No search: every project. */
const EVERY: ProjectSearch = { term: '', unassigned: false };

/**
 * The projects of the caller's workspace, newest first, walked a page at a
 * time up to a thousand: what a reader that names a project by its id, or
 * groups by it, looks it up in. It carries each project's repositories and
 * defaults, so picking one prefills the other chips without a second request.
 * A walk that ended before the last page keeps what it read; the screens that
 * list every project say so through {@link useProjectsStoppedShort}. A picker
 * searches the API instead ({@link useProjectOptions}).
 *
 * Pass `select` to subscribe to less than the whole list; a component that
 * only needs it inside an event handler uses `useProjectsSnapshot` instead.
 */
export function useProjects<TData = ProjectEntity[]>(
  options: { select?: (rows: ProjectEntity[]) => TData } = {},
) {
  const { select } = options;
  return useQuery<ProjectWalk, Error, TData>({
    ...useProjectListQuery(),
    select: (walk) => (select ? select(walk.items) : (walk.items as TData)),
  });
}

/**
 * {@link useProjects} under a Suspense `QueryState`; `select` reads less than
 * the whole list, as there.
 */
export function useSuspenseProjects<TData = ProjectEntity[]>(
  select?: (rows: ProjectEntity[]) => TData,
) {
  return useSuspenseQuery<ProjectWalk, Error, TData>({
    ...useProjectListQuery(),
    select: (walk) => (select ? select(walk.items) : (walk.items as TData)),
  });
}

/**
 * Why the walk of every project ended before the last page, or `null`: a
 * later page failed, or the workspace has more than the walk reads. A screen
 * that lists every project says so beside the ones it has.
 */
export function useProjectsStoppedShort(): Error | null {
  const { data } = useQuery<ProjectWalk, Error, Error | null>({
    ...useProjectListQuery(),
    select: (walk) => walk.stoppedShort,
  });
  return data ?? null;
}

/**
 * The projects and the hosts under a Suspense `QueryState`, fetched side by
 * side: what New automation prefills its draft from. `error` is the first
 * refetch that failed over data already drawn.
 */
export function useSuspenseNewAutomation() {
  const [projects, hosts] = useSuspenseQueries({
    queries: [useProjectListQuery(), useHostListQuery()],
  });
  return {
    projects: projects.data.items,
    hosts: hosts.data,
    error: projects.error ?? hosts.error,
  };
}

/**
 * The projects read, for every hook over it: the key and the walk, once, each
 * project written to its detail. Not in the barrel; the sidebars' combined
 * Suspense reads spread it, and read `items` off its answer.
 */
export function useProjectListQuery() {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return {
    queryKey: projectsKeys.list(),
    queryFn: async () => {
      const askedAt = Date.now();
      const walk = await app.projects.findEvery();
      seedDetails(queryClient, walk.items, projectsKeys.detail, askedAt);
      return walk;
    },
  };
}

/**
 * The projects with `ids` (sorted, each once), for a read that names them
 * past the walk of every project; each is written to its detail. No ids is
 * an empty answer that asks nothing.
 */
function useProjectsByIdsQuery(ids: readonly string[]) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return {
    queryKey: projectsKeys.byIds(ids),
    queryFn: async (): Promise<ProjectEntity[]> => {
      if (ids.length === 0) return [];
      const askedAt = Date.now();
      const rows = await app.projects.findByIds(ids);
      seedDetails(queryClient, rows, projectsKeys.detail, askedAt);
      return rows;
    },
    ...(ids.length === 0 ? { initialData: [] as ProjectEntity[] } : {}),
  };
}

/**
 * The projects with `ids` a list names but the walk of every project did not
 * reach (`missingProjectIds`), read by id: a list grouped by project merges
 * them in, so nothing filed under one past the walk loses its group. The
 * answer on screen stays while one for new ids is on its way, so a list
 * never waits on it.
 */
export function useProjectsByIds(ids: readonly string[]) {
  return useQuery<ProjectEntity[], Error>({
    ...useProjectsByIdsQuery(ids),
    placeholderData: keepPreviousData,
  });
}

/**
 * The projects as the cache holds them right now, without subscribing to them.
 *
 * For a read that happens in an event handler — the send that checks the
 * picked project still exists — where `useProjects` would re-render the
 * component on every refetch for a list it never draws. `undefined` until
 * something on screen has read the list.
 */
export function useProjectsSnapshot(): () => ProjectEntity[] | undefined {
  const queryClient = useQueryClient();
  return () => queryClient.getQueryData<ProjectWalk>(projectsKeys.list())?.items;
}

/**
 * One project by its id for a page that says when it is gone: `null` when the
 * API answers 404, never a lookup in the walk of every project, which knows
 * nothing of one past it. Its own key under the project's detail, so the
 * project's writes read it again.
 */
export function useProjectOrGoneQuery(id: string) {
  const app = useConsumerApp();
  return {
    queryKey: [...projectsKeys.detail(id), 'or-gone'] as const,
    queryFn: async (): Promise<ProjectEntity | null> => {
      try {
        return await app.projects.findById(id);
      } catch (error) {
        if (error instanceof AppError && error.status === 404) return null;
        throw error;
      }
    },
  };
}

/**
 * One project by its id under a Suspense `QueryState`, `null` once the API
 * answers 404: a page a link opens on a project, which may be past the walk
 * of every project. A project a list read already holds renders at once.
 */
export function useSuspenseProjectOrGone(id: string) {
  const queryClient = useQueryClient();
  return useSuspenseQuery<ProjectEntity | null, Error>({
    ...useProjectOrGoneQuery(id),
    initialData: () => queryClient.getQueryData<ProjectEntity>(projectsKeys.detail(id)),
    initialDataUpdatedAt: () => queryClient.getQueryState(projectsKeys.detail(id))?.dataUpdatedAt,
  });
}

/**
 * Whether the workspace is known not to hold a project, read off the cached
 * walk when asked (a send): only a walk that answered every page knows that.
 * One that stopped short, or has not answered, knows nothing of a project past
 * it, so the project is taken to be there and the API is the judge.
 */
export function useProjectGoneSnapshot(): (id: string) => boolean {
  const queryClient = useQueryClient();
  return (id) => {
    const walk = queryClient.getQueryData<ProjectWalk>(projectsKeys.list());
    return (
      walk !== undefined &&
      walk.stoppedShort === null &&
      !walk.items.some((project) => project.id === id)
    );
  };
}

/**
 * A project by its id as the cache holds it right now, without subscribing:
 * the walk and a read by id both write it there. `undefined` for one nothing
 * has read.
 */
export function useProjectSnapshot(): (id: string) => ProjectEntity | undefined {
  const queryClient = useQueryClient();
  return (id) => queryClient.getQueryData<ProjectEntity>(projectsKeys.detail(id));
}

/**
 * A picker's projects for what the reader typed (`search`, settled): the
 * first {@link PICKER_OPTIONS_LIMIT} matches, newest first, and how many match in
 * all. The answer on screen stays while the next search is on its way.
 */
export function useProjectOptions(search: ProjectSearch = EVERY) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useQuery<ProjectPage, Error>({
    queryKey: projectsKeys.options(search),
    queryFn: async () => {
      const askedAt = Date.now();
      const page = await app.projects.findPage({
        ...(search.term ? { q: search.term, unassigned: search.unassigned } : {}),
        limit: PICKER_OPTIONS_LIMIT,
      });
      seedDetails(queryClient, page.items, projectsKeys.detail, askedAt);
      return page;
    },
    placeholderData: keepPreviousData,
  });
}

/** How an address names the Unassigned project, whatever its slug. */
const UNASSIGNED_SLUG = 'unassigned';

/** Whether `project` is one a view's `slugs` pick. */
function pickedBy(slugs: readonly string[], project: ProjectEntity): boolean {
  return slugs.includes(project.slug) || (project.isUnassigned && slugs.includes(UNASSIGNED_SLUG));
}

/**
 * The projects a view's address picks by slug (`?project=web,billing`), read
 * from the API by those slugs rather than looked up in the walk of every
 * project, which knows nothing of one past it: a project the picker's search
 * found anywhere in the workspace resolves, and keeps resolving after the
 * search clears. A slug no project holds names nothing. While the read is on
 * its way, the walk answers when it can: when it read every page, or holds
 * every slug. Nothing is asked for no slugs; past {@link PROJECT_SLUGS_MAX}
 * the rest name nothing.
 */
export function useProjectsBySlugs<TData = ProjectEntity[]>(
  slugs: readonly string[],
  options: { select?: (rows: ProjectEntity[]) => TData } = {},
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const asked = [...new Set(slugs)].sort().slice(0, PROJECT_SLUGS_MAX);
  const { select } = options;
  return useQuery<ProjectEntity[], Error, TData>({
    queryKey: projectsKeys.bySlugs(asked),
    queryFn: asked.length
      ? async () => {
          const askedAt = Date.now();
          // One more than the slugs: a project may hold `unassigned` beside the Unassigned one.
          const page = await app.projects.findPage({
            slugs: asked,
            limit: Math.min(asked.length + 1, PAGINATION.MAX_LIMIT),
          });
          seedDetails(queryClient, page.items, projectsKeys.detail, askedAt);
          return page.items;
        }
      : skipToken,
    placeholderData: () => {
      const walk = queryClient.getQueryData<ProjectWalk>(projectsKeys.list());
      if (!walk) return undefined;
      const rows = walk.items.filter((project) => pickedBy(asked, project));
      const holdsEvery = asked.every((slug) => rows.some((project) => pickedBy([slug], project)));
      return walk.stoppedShort === null || holdsEvery ? rows : undefined;
    },
    ...(select ? { select } : {}),
  });
}

/**
 * A project picker's search, as the reader types: `search` takes each change
 * of the typed text, and once typing settles the API is asked for the first
 * matches. `unassignedLabel` is the reader's name for the Unassigned project,
 * which the API does not know, so a search for it still finds it. The answer
 * on screen stays while the next one is on its way (`PickerRead`). A picker
 * that takes only a real project passes `null`: Unassigned is in neither its
 * rows nor its count.
 */
export function useProjectPicker(unassignedLabel: string | null): PickerRead<ProjectEntity> {
  const settled = useSettledSearch();
  const search = sessionSearchOf(settled.term, unassignedLabel ?? '');
  const read = pickerReadOf(settled, useProjectOptions(search));
  return unassignedLabel === null ? withoutUnassigned(read) : read;
}

/**
 * A search that names no label never matches Unassigned. With nothing typed
 * the API answers it too: a row on this page, or one of those counted past it.
 */
export function withoutUnassigned(read: PickerRead<ProjectEntity>): PickerRead<ProjectEntity> {
  const items = read.items.filter((project) => !project.isUnassigned);
  const past = !read.query && read.more > 0 && items.length === read.items.length;
  return { ...read, items, more: past ? read.more - 1 : read.more };
}

/**
 * One project, by id, for a reader that draws its own loading: the name of a
 * pick a picker's page does not hold. A list read already holds it, so it
 * renders from there and asks only for one no list has read. Nothing is asked
 * while `id` is undefined.
 */
export function useProject(id: string | undefined) {
  const app = useConsumerApp();
  return useQuery<ProjectEntity, Error>({
    queryKey: projectsKeys.detail(id),
    queryFn: id ? () => app.projects.findById(id) : skipToken,
  });
}

/**
 * The projects screen's cards under its search (`search`, settled), newest
 * first, a page at a time under a Suspense `QueryState`: Load more reads the
 * next. `rows` are the ones read, `total` every one the search keeps.
 */
export function useSuspenseProjectFeed(search: ProjectSearch = EVERY) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const query = useSuspenseInfiniteQuery<
    ProjectPage,
    Error,
    InfiniteData<ProjectPage, string | null>,
    ReturnType<typeof projectsKeys.feed>,
    string | null
  >({
    queryKey: projectsKeys.feed(search),
    queryFn: async ({ pageParam }) => {
      const askedAt = Date.now();
      const page = await app.projects.findPage({
        ...(search.term ? { q: search.term, unassigned: search.unassigned } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
        limit: FEED_PAGE_SIZE,
      });
      seedDetails(queryClient, page.items, projectsKeys.detail, askedAt);
      return page;
    },
    initialPageParam: null,
    getNextPageParam: (page) => page.next,
  });
  return loadMoreOf(query, idOf);
}

const idOf = (project: ProjectEntity) => project.id;

export const useCreateProject = mutation<ProjectEntity, CreateProjectInput>({
  run: (app, input) => app.projects.create(input),
  invalidates: () => [projectsKeys.lists()],
});

export interface UpdateProjectVariables {
  id: string;
  input: UpdateProjectInput;
}

export const useUpdateProject = mutation<ProjectEntity, UpdateProjectVariables>({
  run: (app, { id, input }) => app.projects.update(id, input),
  invalidates: () => [projectsKeys.lists(), projectsKeys.details()],
});

/** Archive: the row stays so its slug is never reissued, and the listing leaves it out. */
export const useArchiveProject = mutation<ProjectEntity, string>({
  run: (app, id) => app.projects.archive(id),
  invalidates: () => [projectsKeys.lists(), projectsKeys.details()],
});
