'use client';

import { useQuery, useSuspenseQuery, withCacheOnSuccess } from '@oppenheimer/frontend-core/react';
import {
  type InfiniteData,
  keepPreviousData,
  type QueryClient,
  type QueryKey,
  skipToken,
  type UseMutationOptions,
  useMutation,
  useQueryClient,
  useSuspenseInfiniteQuery,
} from '@tanstack/react-query';
import { CONSUMER_CONFIG } from '../config';
import type {
  AutomationEntity,
  AutomationInput,
  AutomationPage,
  AutomationRunEntity,
  AutomationWalk,
  RunHistory,
  RunHistoryFilter,
  RunPage,
  RunsFilter,
  TriggerInput,
  TriggerPreview,
  UpdateAutomationInput,
} from '../modules/automations/automation.entity';
import type { AutomationsFilter } from '../modules/automations/automations.repository';
import { automationsKeys } from './automations.keys';
import { useConsumerApp } from './context';
import { usePollWhile } from './live-poll';
import { loadMoreOf, nextPageOf } from './load-more';
import { mutation } from './mutation';
import { seedDetails } from './seed-details';

type GithubTriggerInput = Extract<TriggerInput, { source: 'github' }>;

/** The sidebar's page: long enough to fill it, so Load more is for a long workspace. */
const FEED_PAGE_SIZE = 50;

/** A picker's first matches: past them, the reader types more. */
const OPTIONS_LIMIT = 20;

/** A list read fills each row's detail, so opening one renders on the click. */
function useSeeded<A extends unknown[], T>(
  read: (...args: A) => Promise<T>,
  rows: (answer: T) => AutomationEntity[],
) {
  const queryClient = useQueryClient();
  return async (...args: A) => {
    const askedAt = Date.now();
    const answer = await read(...args);
    seedDetails(queryClient, rows(answer), automationsKeys.detail, askedAt);
    return answer;
  };
}

/** A list polls while one of the rows it holds, as `rows` reads them, has a run going. */
function useListPoll<T>(queryKey: QueryKey, rows: (data: T) => AutomationEntity[]) {
  return usePollWhile<T>('liveRun', queryKey, (data) =>
    data ? rows(data).some((automation) => automation.isRunning) : false,
  );
}

/**
 * One page of the workspace's automations under the table's filters, oldest
 * first, under a Suspense `QueryState`, with the total, each status pill's
 * count and the facets the filter row offers. Each row carries its status,
 * its next run and its last six runs, and fills its detail. A new filter is a
 * new key, which suspends: the table reads its filter through
 * `useDeferredValue`, so the page on screen stays until the next answers.
 */
export function useSuspenseAutomationPage(filter: AutomationsFilter) {
  const app = useConsumerApp();
  const queryKey = automationsKeys.page(filter);
  return useSuspenseQuery<AutomationPage, Error>({
    queryKey,
    queryFn: useSeeded(
      () => app.automations.findPage(filter),
      (page) => page.items,
    ),
    ...useListPoll<AutomationPage>(queryKey, (page) => page.items),
  });
}

/**
 * The sidebar's automations under its search (`q`, settled), oldest first, a
 * page at a time under a Suspense `QueryState`: Load more reads the next one.
 * `rows` are the ones read, `total` every one the search keeps (`LoadMore`),
 * `owners` how many projects have one.
 */
export function useSuspenseAutomationFeed(q: string) {
  const app = useConsumerApp();
  const queryKey = automationsKeys.feed(q);
  const query = useSuspenseInfiniteQuery<
    AutomationPage,
    Error,
    InfiniteData<AutomationPage, number>,
    ReturnType<typeof automationsKeys.feed>,
    number
  >({
    queryKey,
    queryFn: useSeeded(
      ({ pageParam }: { pageParam: number }) =>
        app.automations.findPage({ ...(q ? { q } : {}), page: pageParam, limit: FEED_PAGE_SIZE }),
      (page) => page.items,
    ),
    initialPageParam: 1,
    getNextPageParam: nextPageOf,
    ...useListPoll<InfiniteData<AutomationPage, number>>(queryKey, (data) =>
      data.pages.flatMap((page) => page.items),
    ),
  });
  return {
    ...loadMoreOf(query, idOf),
    /** How many projects have an automation, whatever the search. */
    owners: query.data.pages[0]?.facets.owners.length ?? 0,
  };
}

const idOf = (automation: AutomationEntity) => automation.id;

/**
 * A picker's automations for what the reader typed (`q`, settled): the first
 * {@link OPTIONS_LIMIT} matches, oldest first, and how many match in all.
 * The answer on screen stays while the next search is on its way.
 */
export function useAutomationOptions(q: string) {
  const app = useConsumerApp();
  return useQuery<AutomationPage, Error>({
    queryKey: automationsKeys.options(q),
    queryFn: () => app.automations.findPage({ ...(q ? { q } : {}), limit: OPTIONS_LIMIT }),
    placeholderData: keepPreviousData,
  });
}

/**
 * Every automation that runs on a schedule and is not paused (the calendar's
 * runs), walked a page at a time. `stoppedShort` says the walk ended before
 * the last page, and the calendar says so beside the ones it read.
 */
export function useScheduledAutomations<TData = AutomationWalk>(
  select?: (walk: AutomationWalk) => TData,
) {
  const app = useConsumerApp();
  return useQuery<AutomationWalk, Error, TData>({
    queryKey: automationsKeys.scheduled(),
    queryFn: useSeeded(
      () => app.automations.findEveryScheduled(),
      (walk) => walk.items,
    ),
    ...(select ? { select } : {}),
  });
}

/**
 * One automation for a reader that draws its own loading (the phone's page,
 * the name of the Runs tab's picked automation), polling while one of its
 * runs is going. Nothing is asked while `id` is undefined.
 */
export function useAutomation(id: string | undefined) {
  const app = useConsumerApp();
  return useQuery<AutomationEntity, Error>({
    queryKey: automationsKeys.detail(id),
    queryFn: id ? () => app.automations.findById(id) : skipToken,
    ...useAutomationPoll(id),
  });
}

/**
 * One automation under a Suspense `QueryState`, polling while one of its runs
 * is going; `data` is always the automation.
 */
export function useSuspenseAutomation(id: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<AutomationEntity, Error>({
    queryKey: automationsKeys.detail(id),
    queryFn: () => app.automations.findById(id),
    ...useAutomationPoll(id),
  });
}

/** An automation polls while one of its runs is going. */
function useAutomationPoll(id: string | undefined) {
  return usePollWhile<AutomationEntity>(
    'liveRun',
    automationsKeys.detail(id),
    (automation) => automation?.isRunning ?? false,
  );
}

/**
 * A page of runs under a Suspense `QueryState`, polling while one is live.
 * A new filter is a new key, which suspends: the list reads its filter
 * through `useDeferredValue`, so the page on screen stays until the next one
 * has answered.
 */
export function useSuspenseAutomationRuns(filter: RunsFilter) {
  const app = useConsumerApp();
  return useSuspenseQuery<RunPage, Error>({
    queryKey: automationsKeys.runList(filter),
    queryFn: () => app.automations.findRuns(filter),
    ...usePollWhile<RunPage>(
      'liveRun',
      automationsKeys.runList(filter),
      (page) => page?.items.some((run) => run.isLive) ?? false,
    ),
  });
}

/**
 * The run-history chart under a Suspense `QueryState`: one bar per local day
 * of the viewer's zone.
 */
export function useSuspenseRunHistory(filter: RunHistoryFilter) {
  const app = useConsumerApp();
  return useSuspenseQuery<RunHistory, Error>({
    queryKey: automationsKeys.history(filter),
    queryFn: () => app.automations.history(filter),
  });
}

/**
 * What a GitHub trigger card would have matched in the last week: the
 * editor's live line under the card. Pass `undefined` while the card is not
 * complete enough to ask.
 */
export function useTriggerPreview(trigger: GithubTriggerInput | undefined) {
  const app = useConsumerApp();
  return useQuery<TriggerPreview, Error>({
    queryKey: automationsKeys.preview(trigger),
    queryFn: trigger ? () => app.automations.previewTrigger(trigger) : skipToken,
    placeholderData: keepPreviousData,
    staleTime: CONSUMER_CONFIG.automations.triggerPreviewStaleMs,
  });
}

/**
 * What an automations write refreshes. An answer that is the automation's row
 * replaces its detail and its list row. A new automation has no list row yet,
 * so the list is read again. Runs are read again only by a write that can
 * change a run row: an update (every row carries the automation's name), a
 * run, a delete. Nothing touches the trigger preview, which reads GitHub.
 * Reads of the rows it writes that are already in flight are cancelled first,
 * so an answer from before the write cannot land on top of it.
 */
type AutomationWrite =
  | { saved: AutomationEntity; runs: boolean }
  | { added: AutomationEntity }
  | { removed: string }
  | { ran: string };

async function settleAutomation(queryClient: QueryClient, write: AutomationWrite) {
  const refetch = (...keys: QueryKey[]) =>
    Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  if ('saved' in write) {
    const { saved, runs } = write;
    await queryClient.cancelQueries({ queryKey: automationsKeys.detail(saved.id), exact: true });
    queryClient.setQueryData(automationsKeys.detail(saved.id), saved);
    // The lists are read again rather than patched: a status or a name can
    // move the row out of a filter, a search or a page.
    return runs
      ? refetch(automationsKeys.lists(), automationsKeys.runs())
      : refetch(automationsKeys.lists());
  }
  if ('added' in write) {
    queryClient.setQueryData(automationsKeys.detail(write.added.id), write.added);
    return refetch(automationsKeys.lists());
  }
  if ('removed' in write) {
    queryClient.removeQueries({ queryKey: automationsKeys.detail(write.removed), exact: true });
    return refetch(automationsKeys.lists(), automationsKeys.runs());
  }
  return refetch(
    automationsKeys.detail(write.ran),
    automationsKeys.lists(),
    automationsKeys.runs(),
  );
}

export const useCreateAutomation = mutation<AutomationEntity, AutomationInput>({
  run: (app, input) => app.automations.create(input),
  update: (queryClient, added) => settleAutomation(queryClient, { added }),
});

export interface UpdateAutomationVariables {
  id: string;
  input: UpdateAutomationInput;
}

/**
 * Save an edit. A refused one reads the automation again: a save over somebody
 * else's is refused until the editor is opened on what they saved, and a cached
 * copy still counted fresh would open it on the old version once more.
 */
export function useUpdateAutomation(
  options?: UseMutationOptions<AutomationEntity, Error, UpdateAutomationVariables>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateAutomationVariables) => app.automations.update(id, input),
    ...withCacheOnSuccess(options, (saved) => settleAutomation(queryClient, { saved, runs: true })),
    onError: (...args) => {
      const [, { id }] = args;
      void queryClient.invalidateQueries({ queryKey: automationsKeys.detail(id), exact: true });
      return options?.onError?.(...args);
    },
  });
}

export interface PauseAutomationVariables {
  id: string;
  paused: boolean;
}

/** Pause or resume: triggers are ignored while paused, and Run now still works. */
export const useSetAutomationPaused = mutation<AutomationEntity, PauseAutomationVariables>({
  run: (app, { id, paused }) => (paused ? app.automations.pause(id) : app.automations.resume(id)),
  update: (queryClient, saved) => settleAutomation(queryClient, { saved, runs: false }),
});

/** Duplicate: the copy is the caller's, and starts paused only if the original was. */
export const useDuplicateAutomation = mutation<AutomationEntity, string>({
  run: (app, id) => app.automations.duplicate(id),
  update: (queryClient, added) => settleAutomation(queryClient, { added }),
});

/**
 * Delete: its triggers stop now, and its past runs are kept. The deleted
 * automation's own read is dropped rather than left stale, so nothing asks
 * the API again for a row that is gone.
 */
export const useDeleteAutomation = mutation<void, string>({
  run: (app, id) => app.automations.remove(id),
  update: (queryClient, _data, removed) => settleAutomation(queryClient, { removed }),
});

export interface RunAutomationVariables {
  id: string;
  /** One per click: a retried request with the same key is the same run. */
  idempotencyKey: string;
}

/** Run now, whether or not the automation is paused. */
export const useRunAutomation = mutation<AutomationRunEntity, RunAutomationVariables>({
  run: (app, { id, idempotencyKey }) => app.automations.run(id, idempotencyKey),
  update: (queryClient, _run, { id }) => settleAutomation(queryClient, { ran: id }),
});
