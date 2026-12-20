'use client';

import { useQuery, useSuspenseQuery, withCacheOnSuccess } from '@oppenheimer/frontend-core/react';
import {
  type InfiniteData,
  type UseMutationOptions,
  useMutation,
  useQueryClient,
  useSuspenseInfiniteQuery,
} from '@tanstack/react-query';
import type { ListPageOf } from '../modules/automations/automation.entity';
import type { BotRoutineEntity, IssuedBotRoutineWebhook } from '../modules/bots/bot.entity';
import type { RoutinePage, RoutinesFilter } from '../modules/bots/bots.repository';
import { botsKeys } from './bots.keys';
import { useConsumerApp } from './context';
import { usePollWhile } from './live-poll';
import { loadMoreOf, nextPageOf } from './load-more';

/**
 * A bot's routines: the Routines tab's list and what it does to one. The list
 * hangs under the bot's detail key, so deleting the bot drops it, and every
 * write here settles the same way: the list is read again, which carries each
 * routine's next run from now.
 */

/** The Routines tab's page: a bot rarely has more, and Load more reads the rest. */
const ROUTINE_PAGE_SIZE = 25;

/** How many routines the chat panel says run next. */
const NEXT_ROUTINES = 2;

/**
 * A bot's routines, oldest first, a page at a time under a Suspense
 * `QueryState`, polling while one on screen runs: `rows` are the ones read,
 * `total` how many it has in all (`LoadMore`).
 */
export function useSuspenseBotRoutines(id: string) {
  const app = useConsumerApp();
  const queryKey = botsKeys.routineList(id);
  const query = useSuspenseInfiniteQuery<
    ListPageOf<BotRoutineEntity>,
    Error,
    InfiniteData<ListPageOf<BotRoutineEntity>, number>,
    ReturnType<typeof botsKeys.routineList>,
    number
  >({
    queryKey,
    queryFn: ({ pageParam }) =>
      app.bots.findRoutines(id, { page: pageParam, limit: ROUTINE_PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: nextPageOf,
    ...usePollWhile<InfiniteData<ListPageOf<BotRoutineEntity>, number>>(
      'liveRun',
      queryKey,
      (data) =>
        data?.pages.some((page) => page.items.some((routine) => routine.isRunning)) ?? false,
    ),
  });
  return loadMoreOf(query, (routine: BotRoutineEntity) => routine.id);
}

/**
 * The routines a bot runs next, for a reader that draws nothing while they
 * load (the chat's panel): the soonest runs first, then the paused ones, the
 * first {@link NEXT_ROUTINES} of them, ordered by the API; `total` is how
 * many have a run coming or are paused.
 */
export function useBotNextRoutines(id: string) {
  const app = useConsumerApp();
  return useQuery<ListPageOf<BotRoutineEntity>, Error>({
    queryKey: botsKeys.routineNext(id),
    queryFn: () => app.bots.findRoutines(id, { order: 'next', limit: NEXT_ROUTINES }),
  });
}

/**
 * One page of every bot's routines in the workspace (`/automations`) under
 * the tab's filters, with each status pill's count and the facets, under a
 * Suspense `QueryState`, polling while one on the page runs. The tab reads
 * its filter through `useDeferredValue`, so the page on screen stays until
 * the next one answers.
 */
export function useSuspenseAllBotRoutines(filter: RoutinesFilter) {
  const app = useConsumerApp();
  const queryKey = botsKeys.allRoutinePage(filter);
  return useSuspenseQuery<RoutinePage, Error>({
    queryKey,
    queryFn: () => app.bots.findAllRoutines(filter),
    ...usePollWhile<RoutinePage>(
      'liveRun',
      queryKey,
      (page) => page?.items.some((routine) => routine.isRunning) ?? false,
    ),
  });
}

export interface BotRoutineVariables {
  id: string;
  routineId: string;
}

export interface SetBotRoutineEnabledVariables extends BotRoutineVariables {
  enabled: boolean;
}

export interface UpdateBotRoutineVariables extends BotRoutineVariables {
  /** Only what changed; a field left out stays as the server has it. */
  name?: string;
  prompt?: string;
}

export interface RunBotRoutineVariables extends BotRoutineVariables {
  /** One per click, so a retried request is the same run. */
  idempotencyKey: string;
}

export interface IssueBotRoutineWebhookVariables extends BotRoutineVariables {
  /** Also issue a signing secret every request must then be signed with. */
  signed: boolean;
}

/** A write to one routine, settled by reading the bot's list again. */
function useRoutineWrite<TVariables extends BotRoutineVariables, TData = void>(
  write: (variables: TVariables) => Promise<TData>,
  options?: UseMutationOptions<TData, Error, TVariables>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    ...withCacheOnSuccess(options, (_data, { id }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: botsKeys.routines(id) }),
        queryClient.invalidateQueries({ queryKey: botsKeys.allRoutines() }),
      ]),
    ),
  });
}

/** The Routines tab's switch. */
export function useSetBotRoutineEnabled(
  options?: UseMutationOptions<void, Error, SetBotRoutineEnabledVariables>,
) {
  const app = useConsumerApp();
  return useRoutineWrite(
    ({ id, routineId, enabled }: SetBotRoutineEnabledVariables) =>
      app.bots.setRoutineEnabled(id, routineId, enabled),
    options,
  );
}

/** The Routines tab's Edit dialog: the routine's name and prompt. */
export function useUpdateBotRoutine(
  options?: UseMutationOptions<void, Error, UpdateBotRoutineVariables>,
) {
  const app = useConsumerApp();
  return useRoutineWrite(
    ({ id, routineId, ...changes }: UpdateBotRoutineVariables) =>
      app.bots.updateRoutine(id, routineId, changes),
    options,
  );
}

/** Run now: the routine reads running, and the list polls until its turn ends. */
export function useRunBotRoutine(
  options?: UseMutationOptions<void, Error, RunBotRoutineVariables>,
) {
  const app = useConsumerApp();
  return useRoutineWrite(
    ({ id, routineId, idempotencyKey }: RunBotRoutineVariables) =>
      app.bots.runRoutine(id, routineId, idempotencyKey),
    options,
  );
}

/**
 * A new webhook URL for a routine, replacing its old one. The URL and secret
 * are in the mutation's result alone: the list never carries them.
 */
export function useIssueBotRoutineWebhook(
  options?: UseMutationOptions<IssuedBotRoutineWebhook, Error, IssueBotRoutineWebhookVariables>,
) {
  const app = useConsumerApp();
  return useRoutineWrite(
    ({ id, routineId, signed }: IssueBotRoutineWebhookVariables) =>
      app.bots.issueRoutineWebhook(id, routineId, signed),
    options,
  );
}

export function useRevokeBotRoutineWebhook(
  options?: UseMutationOptions<void, Error, BotRoutineVariables>,
) {
  const app = useConsumerApp();
  return useRoutineWrite(
    ({ id, routineId }: BotRoutineVariables) => app.bots.revokeRoutineWebhook(id, routineId),
    options,
  );
}

export function useDeleteBotRoutine(
  options?: UseMutationOptions<void, Error, BotRoutineVariables>,
) {
  const app = useConsumerApp();
  return useRoutineWrite(
    ({ id, routineId }: BotRoutineVariables) => app.bots.deleteRoutine(id, routineId),
    options,
  );
}
