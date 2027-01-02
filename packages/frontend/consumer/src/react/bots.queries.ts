'use client';

import {
  shareEntities,
  useQueries,
  useQuery,
  useSuspenseInfiniteQuery,
  useSuspenseQueries,
  useSuspenseQuery,
  withCacheOnSuccess,
} from '@oppenheimer/frontend-core/react';
import { linesInPlace } from '@oppenheimer/shared/bots';
import type {
  BotDocumentName,
  BotSection,
  SaveBotMemoryDto,
} from '@oppenheimer/shared/schemas/bot';
import type {
  BotComputerFileResponse,
  BotComputerResponse,
} from '@oppenheimer/shared/schemas/bot-computer';
import {
  type InfiniteData,
  keepPreviousData,
  type QueryClient,
  skipToken,
  type UseMutationOptions,
  type UseQueryOptions,
  type UseQueryResult,
  useIsMutating,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type BotDocumentEntity,
  BotEntity,
  type BotGroupEntity,
  type BotListPage,
  type BotListWalk,
  type BotMemoryFactEntity,
  type BotRevisionPage,
  type PersonAbout,
  type PersonFactPage,
  type SaveBotDocumentInput,
  type UpdateBotFactInput,
  type UpdateBotInput,
} from '../modules/bots/bot.entity';
import type { BotComputerTarget } from '../modules/bots/bot-computer';
import { botsKeys } from './bots.keys';
import { useConsumerApp } from './context';
import { useHostListQuery, useHostPresencePoll } from './hosts.queries';
import { mutation } from './mutation';
import {
  PICKER_OPTIONS_LIMIT,
  type PickerRead,
  pickerReadOf,
  useSettledSearch,
} from './picker-search';
import { seedDetails } from './seed-details';

/**
 * The bots read: the key, and a walk of every bot (up to a thousand) that
 * fills each bot's detail. The sidebars and the readers that name a bot by
 * its id spread it and read `items` off its answer.
 */
export function useBotListQuery() {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return {
    queryKey: botsKeys.list(),
    queryFn: async () => {
      const askedAt = Date.now();
      const walk = await app.bots.findEvery();
      seedDetails(queryClient, walk.items, botsKeys.detail, askedAt);
      return walk;
    },
  };
}

function useBotGroupListQuery() {
  const app = useConsumerApp();
  return { queryKey: botsKeys.groupList(), queryFn: () => app.bots.findEveryGroup() };
}

/**
 * The workspace's bots in the Employees order: by group, then Ungrouped, each
 * by position, walked a page at a time up to a thousand. A walk that ended
 * before the last page keeps what it read; the lists of every bot say so
 * through {@link useBotsStoppedShort}. A picker searches the API instead
 * ({@link useBotOptions}).
 */
export function useBots<TData = BotEntity[]>(
  options: { select?: (rows: BotEntity[]) => TData; enabled?: boolean } = {},
) {
  const { select, enabled } = options;
  return useQuery<BotListWalk<BotEntity>, Error, TData>({
    ...useBotListQuery(),
    select: (walk) => (select ? select(walk.items) : (walk.items as TData)),
    ...(enabled === undefined ? {} : { enabled }),
  });
}

/**
 * Why the walk of the bots, or of their groups, ended before the last page,
 * or `null`: a later page failed, or the workspace has more than it reads.
 */
export function useBotsStoppedShort(): Error | null {
  const bots = useQuery<BotListWalk<BotEntity>, Error, Error | null>({
    ...useBotListQuery(),
    select: (walk) => walk.stoppedShort,
  });
  const groups = useQuery<BotListWalk<BotGroupEntity>, Error, Error | null>({
    ...useBotGroupListQuery(),
    select: (walk) => walk.stoppedShort,
  });
  return bots.data ?? groups.data ?? null;
}

/**
 * The bots as last read, for a handler that needs every one without
 * subscribing to the list (a section's drag, which draws only its own).
 */
export function useBotsSnapshot(): () => BotEntity[] | undefined {
  const queryClient = useQueryClient();
  return () => queryClient.getQueryData<BotListWalk<BotEntity>>(botsKeys.list())?.items;
}

/** The sidebar's groups, in their order: a picker that waits on nothing. */
export function useBotGroups<TData = BotGroupEntity[]>(
  options: { select?: (rows: BotGroupEntity[]) => TData; enabled?: boolean } = {},
) {
  const { select, enabled } = options;
  return useQuery<BotListWalk<BotGroupEntity>, Error, TData>({
    ...useBotGroupListQuery(),
    select: (walk) => (select ? select(walk.items) : (walk.items as TData)),
    ...(enabled === undefined ? {} : { enabled }),
  });
}

/**
 * A picker's bots for `term` (settled): the first {@link PICKER_OPTIONS_LIMIT}
 * whose name holds it, in the Employees order, and how many match in all. The
 * answer on screen stays while the next one is on its way; nothing is asked
 * while `enabled` is false.
 */
export function useBotOptions(term: string, options: { enabled?: boolean } = {}) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useQuery<BotListPage<BotEntity>, Error>({
    queryKey: botsKeys.options(term),
    queryFn: async () => {
      const askedAt = Date.now();
      const page = await app.bots.findPage({
        ...(term ? { q: term } : {}),
        limit: PICKER_OPTIONS_LIMIT,
      });
      seedDetails(queryClient, page.items, botsKeys.detail, askedAt);
      return page;
    },
    placeholderData: keepPreviousData,
    ...(options.enabled === undefined ? {} : { enabled: options.enabled }),
  });
}

/**
 * A bot picker's search, as the reader types: `search` takes each change of
 * the typed text, and once typing settles the API is asked for the first
 * matches (`PickerRead`).
 */
export function useBotPicker(): PickerRead<BotEntity> {
  const settled = useSettledSearch();
  return pickerReadOf(settled, useBotOptions(settled.term));
}

/**
 * The Employees sidebar's two reads under a Suspense `QueryState`: the
 * groups and the bots in them, fetched side by side. `stoppedShort` says a
 * walk ended before its last page, so the sidebar is not all of them;
 * `error` is the first refetch that failed over data already drawn.
 */
export function useSuspenseBotsAndGroups() {
  const [bots, groups] = useSuspenseQueries({
    queries: [useBotListQuery(), useBotGroupListQuery()],
  });
  return {
    bots: bots.data.items,
    groups: groups.data.items,
    stoppedShort: bots.data.stoppedShort ?? groups.data.stoppedShort,
    error: bots.error ?? groups.error,
  };
}

/**
 * The bots one console section lists beside Employees, in the Employees order,
 * under a Suspense `QueryState`. It narrows the one bots read, so a chat that
 * moves a bot's last line moves it here too; `error` is a refetch that failed
 * over data already drawn.
 */
export function useSuspenseSectionBots(section: BotSection) {
  return useSuspenseQuery<BotListWalk<BotEntity>, Error, BotEntity[]>({
    ...useBotListQuery(),
    select: (walk) => walk.items.filter((bot) => bot.sections.includes(section)),
  });
}

/**
 * One bot where its read draws no loading or failure of its own: the tab of
 * the bot on screen, sharing the chat's read, or a bot a row names by id
 * (a deleted bot's id is null, and asks nothing).
 */
export function useBot(id: string | null | undefined) {
  const app = useConsumerApp();
  return useQuery<BotEntity, Error>({
    queryKey: botsKeys.detail(id ?? ''),
    queryFn: id ? () => app.bots.findById(id) : skipToken,
  });
}

/**
 * Bots by id, for the few a screen names (a session's side panes): each its
 * own detail read, which the walk of every bot already writes for each row,
 * so only a bot past it costs a request. A bot not read yet, or whose read
 * failed, is not in the map.
 */
export function useBotsById(ids: readonly string[]): ReadonlyMap<string, BotEntity> {
  const app = useConsumerApp();
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: botsKeys.detail(id),
      queryFn: () => app.bots.findById(id),
    })),
    combine: (results: UseQueryResult<BotEntity, Error>[]) =>
      new Map(
        results.flatMap((result) => (result.data ? [[result.data.id, result.data] as const] : [])),
      ),
  });
}

/** One bot under a Suspense `QueryState`; `data` is always the bot. */
export function useSuspenseBot(id: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<BotEntity, Error>({
    queryKey: botsKeys.detail(id),
    queryFn: () => app.bots.findById(id),
  });
}

/**
 * Settings → Runs on's two reads under a Suspense `QueryState`, side by side:
 * the bot (its home host) and the caller's hosts, polling their presence
 * while the page is up so each one's dot stays true. `error` is the first
 * refetch that failed over data already drawn.
 */
export function useSuspenseBotAndHosts(id: string) {
  const app = useConsumerApp();
  const [bot, hosts] = useSuspenseQueries({
    queries: [
      { queryKey: botsKeys.detail(id), queryFn: () => app.bots.findById(id) },
      { ...useHostListQuery(), ...useHostPresencePoll(true) },
    ],
  });
  return { bot: bot.data, hosts: hosts.data, error: bot.error ?? hosts.error };
}

/**
 * Both documents. With the connection down the read fails rather than waits:
 * a Reload that only waited would count as done, and what was typed be given up
 * for a file nobody has read. A read that never waits is not sent again on its
 * own as the connection returns, so that is asked for.
 */
const documentsQuery = (app: ReturnType<typeof useConsumerApp>, id: string) => ({
  queryKey: botsKeys.documentList(id),
  queryFn: () => app.bots.findDocuments(id),
  networkMode: 'always' as const,
  refetchOnReconnect: true,
});

/** Both documents, soul first, for a reader that draws nothing while they load. */
export function useBotDocuments<TData = BotDocumentEntity[]>(
  id: string,
  options?: Omit<UseQueryOptions<BotDocumentEntity[], Error, TData>, 'queryKey' | 'queryFn'>,
) {
  const app = useConsumerApp();
  return useQuery<BotDocumentEntity[], Error, TData>({
    ...documentsQuery(app, id),
    ...options,
  });
}

/** Both documents under a Suspense `QueryState`. */
export function useSuspenseBotDocuments(id: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<BotDocumentEntity[], Error>({
    ...documentsQuery(app, id),
  });
}

/**
 * One document's revisions, newest first, under a Suspense `QueryState`: the
 * first page, then each older one `loadMore` reads. A page that fails keeps
 * the rows already read and is `moreError`; `error` is a refetch that failed
 * over rows already drawn.
 */
export function useSuspenseBotRevisions(id: string, name: BotDocumentName) {
  const app = useConsumerApp();
  const query = useSuspenseInfiniteQuery<
    BotRevisionPage,
    Error,
    ReturnType<typeof botsKeys.revisions>,
    string | null
  >({
    queryKey: botsKeys.revisions(id, name),
    queryFn: ({ pageParam }) => app.bots.findRevisions(id, name, pageParam ?? undefined),
    initialPageParam: null,
    getNextPageParam: (page) => page.nextCursor,
  });
  return {
    revisions: query.data.pages.flatMap((page) => page.revisions),
    hasMore: query.hasNextPage,
    loadMore: () => {
      if (!query.isFetchingNextPage) void query.fetchNextPage();
    },
    loadingMore: query.isFetchingNextPage,
    moreError: query.isFetchNextPageError ? query.error : null,
    error: query.isRefetchError ? query.error : null,
  };
}

/**
 * A bot's two documents and its memory, fetched side by side, for Profile's
 * soul and memory cards. `error` is the first refetch that failed over data
 * already drawn.
 */
export function useSuspenseBotDocumentsAndMemory(id: string) {
  const app = useConsumerApp();
  const [documents, memory] = useSuspenseQueries({
    queries: [
      documentsQuery(app, id),
      { queryKey: botsKeys.memoryList(id), queryFn: () => app.bots.findMemory(id) },
    ],
  });
  return {
    documents: documents.data,
    facts: memory.data,
    error: documents.error ?? memory.error,
  };
}

/**
 * Settings → Computer: what the bot keeps in its home and its jobs, read off
 * its host when the page opens and on Refresh; never polled, since each read
 * walks the bot's home on somebody's machine.
 */
export function useSuspenseBotComputer(id: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<BotComputerResponse, Error>({
    queryKey: botsKeys.computer(id),
    queryFn: () => app.bots.findComputer(id),
  });
}

/**
 * One file of the bot's home or one job's log, while the reader has it open.
 * Dropped from the cache when the viewer closes, so each opening reads the
 * file as it is now: a running job's log grows, and a reopened one shown
 * from the cache would hide what it wrote since.
 */
export function useBotComputerFile(id: string, target: BotComputerTarget) {
  const app = useConsumerApp();
  const ref = target.kind === 'file' ? target.path : target.jobId;
  return useQuery<BotComputerFileResponse, Error>({
    queryKey: botsKeys.computerFile(id, target.kind, ref),
    queryFn: () => app.bots.findComputerFile(id, target),
    gcTime: 0,
    retry: false,
  });
}

/** What a bot remembers, in the order of its document, under a Suspense `QueryState`. */
export function useSuspenseBotMemory(id: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<BotMemoryFactEntity[], Error>({
    queryKey: botsKeys.memoryList(id),
    queryFn: () => app.bots.findMemory(id),
  });
}

/** What the reader wrote about themselves for every bot of theirs, under a Suspense `QueryState`. */
export function useSuspensePersonAbout() {
  const app = useConsumerApp();
  return useSuspenseQuery<PersonAbout, Error>({
    queryKey: botsKeys.personAbout(),
    queryFn: () => app.bots.findPersonAbout(),
  });
}

/**
 * The facts about the reader that a bot of theirs keeps, newest first, under
 * a Suspense `QueryState`: the first page, then each older one `loadMore`
 * reads, and how many there are in all. A page that fails keeps the rows
 * already read and is `moreError`; `error` is a refetch that failed over rows
 * already drawn.
 */
export function useSuspensePersonFacts() {
  const app = useConsumerApp();
  const query = useSuspenseInfiniteQuery<
    PersonFactPage,
    Error,
    ReturnType<typeof botsKeys.personFacts>,
    string | null
  >({
    queryKey: botsKeys.personFacts(),
    queryFn: ({ pageParam }) => app.bots.findPersonFacts(pageParam ?? undefined),
    initialPageParam: null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const pages = query.data.pages;
  return {
    facts: pages.flatMap((page) => page.facts),
    // The newest page's count: a fact saved since the first page counts too.
    total: pages[pages.length - 1]?.total ?? 0,
    hasMore: query.hasNextPage,
    loadMore: () => {
      if (!query.isFetchingNextPage) void query.fetchNextPage();
    },
    loadingMore: query.isFetchingNextPage,
    moreError: query.isFetchNextPageError ? query.error : null,
    error: query.isRefetchError ? query.error : null,
  };
}

/** A row's place in a list, written over by the row the server answered with. */
function replaced<TRow extends { id: string }>(saved: TRow) {
  return (rows: TRow[]) => rows.map((row) => (row.id === saved.id ? saved : row));
}

/** A list without the row that is gone. */
function without<TRow extends { id: string }>(id: string) {
  return (rows: TRow[]) => rows.filter((row) => row.id !== id);
}

/**
 * A bot the server answered with: its detail, and its row in the list. A
 * move between groups or a new position reorders the others, so the list is
 * read again then; a new bot has no row yet, so the list is read again too.
 * The pickers' pages are read again either way: a new name may match another
 * search, or no longer match theirs.
 */
async function settleBot(queryClient: QueryClient, saved: BotEntity, reorders: boolean) {
  await queryClient.cancelQueries({ queryKey: botsKeys.detail(saved.id), exact: true });
  queryClient.setQueryData(botsKeys.detail(saved.id), saved);
  queryClient.setQueryData<BotListWalk<BotEntity>>(
    botsKeys.list(),
    (walk) =>
      walk && {
        ...walk,
        items: walk.items.map((row) => (row.id === saved.id ? shareEntities(row, saved) : row)),
      },
  );
  await queryClient.invalidateQueries({
    queryKey: reorders ? botsKeys.lists() : botsKeys.optionPages(),
  });
}

/**
 * A bot that is gone: its reads are dropped rather than left stale, so nothing
 * asks the API again for it, and its row leaves the list and every picker's
 * page, which is read again for the match that takes its place.
 */
function dropBot(queryClient: QueryClient, id: string) {
  queryClient.removeQueries({ queryKey: botsKeys.detail(id) });
  queryClient.setQueryData<BotListWalk<BotEntity>>(
    botsKeys.list(),
    (walk) => walk && { ...walk, items: without<BotEntity>(id)(walk.items) },
  );
  queryClient.setQueriesData<BotListPage<BotEntity>>(
    { queryKey: botsKeys.optionPages() },
    (page) =>
      page?.items.some((row) => row.id === id)
        ? { ...page, items: without<BotEntity>(id)(page.items), total: page.total - 1 }
        : page,
  );
  void queryClient.invalidateQueries({ queryKey: botsKeys.optionPages() });
}

/** The sidebar's groups, written in place; nothing when they were never read. */
function settleGroups(
  queryClient: QueryClient,
  update: (rows: BotGroupEntity[]) => BotGroupEntity[],
) {
  queryClient.setQueryData<BotListWalk<BotGroupEntity>>(
    botsKeys.groupList(),
    (walk) => walk && { ...walk, items: update(walk.items) },
  );
}

/**
 * A document the server answered with, written into the pair, and its history
 * read again. A read of the pair under way may have left before the save, so
 * it is dropped, and the pair is read again for what it brought of the other.
 */
async function settleDocument(queryClient: QueryClient, id: string, saved: BotDocumentEntity) {
  const list = { queryKey: botsKeys.documentList(id), exact: true };
  await queryClient.cancelQueries(list);
  queryClient.setQueryData<BotDocumentEntity[]>(list.queryKey, (rows) =>
    rows?.map((row) => (row.name === saved.name ? saved : row)),
  );
  void queryClient.invalidateQueries(list);
  await queryClient.invalidateQueries({ queryKey: botsKeys.revisions(id, saved.name) });
}

/** What a bot remembers, written in place; nothing when it was never read. */
function settleFacts(
  queryClient: QueryClient,
  id: string,
  update: (rows: BotMemoryFactEntity[]) => BotMemoryFactEntity[],
) {
  queryClient.setQueryData<BotMemoryFactEntity[]>(
    botsKeys.memoryList(id),
    (rows) => rows && update(rows),
  );
}

/**
 * A fact about the person is read by every bot of theirs, so a change to one,
 * or a move in or out of that scope, refreshes every bot's memory that was
 * read, not only the bot that keeps it.
 */
function refreshSharedMemory(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({
      queryKey: botsKeys.details(),
      predicate: (query) => query.queryKey[3] === 'memory',
    }),
    queryClient.invalidateQueries({ queryKey: botsKeys.personFacts() }),
  ]);
}

/** Whether a fact this bot's list holds is about the person, so its siblings read it too. */
function isSharedFact(queryClient: QueryClient, id: string, factId: string): boolean {
  const rows = queryClient.getQueryData<BotMemoryFactEntity[]>(botsKeys.memoryList(id));
  if (rows?.find((row) => row.id === factId)?.scope === 'person') return true;
  // Forgotten from Settings → Memory, where the bot's own list may not be read.
  const person = queryClient.getQueryData<InfiniteData<PersonFactPage, string | null>>(
    botsKeys.personFacts(),
  );
  return person?.pages.some((page) => page.facts.some((row) => row.id === factId)) ?? false;
}

/**
 * A blank bot (a physicist's name such as "Feynman"); the variables are the
 * sections it shows in, none when left out. Open its chat with the answer.
 */
export const useCreateBot = mutation<BotEntity, BotSection[] | undefined>({
  run: (app, sections) => app.bots.create(sections),
  update: (queryClient, added) => settleBot(queryClient, added, true),
});

/** A copy of the bot, which lands right after it, so the list is read again. */
export const useDuplicateBot = mutation<BotEntity, string>({
  run: (app, id) => app.bots.duplicate(id),
  update: (queryClient, added) => settleBot(queryClient, added, true),
});

export interface UpdateBotVariables {
  id: string;
  input: UpdateBotInput;
}

/** Whether an update moves the bot among the others, so the list's order changes. */
function reorders(input: UpdateBotInput): boolean {
  return 'groupId' in input || 'position' in input;
}

/** The tools' permissions, read again once the approval level moved: a tool nobody set follows it. */
function settleLevel(queryClient: QueryClient, id: string, input: UpdateBotInput) {
  if (!('permission' in input)) return;
  void queryClient.invalidateQueries({ queryKey: botsKeys.permissions(id) });
}

/** A bot with the fields `input` set: itself, and what follows its approval level. */
async function settleUpdate(queryClient: QueryClient, saved: BotEntity, input: UpdateBotInput) {
  settleLevel(queryClient, saved.id, input);
  await settleBot(queryClient, saved, reorders(input));
}

/** Profile, the sidebar group, the home host, and the composer's model, effort and approval. */
export const useUpdateBot = mutation<BotEntity, UpdateBotVariables>({
  run: (app, { id, input }) => app.bots.update(id, input),
  update: async (queryClient, saved, { input }) => {
    await settleUpdate(queryClient, saved, input);
  },
});

/** `bot` with the fields `input` sets; a field it leaves out keeps the bot's. */
function withInput(bot: BotEntity, input: UpdateBotInput): BotEntity {
  const set = Object.entries(input).filter(([, value]) => value !== undefined);
  return Object.assign(Object.create(BotEntity.prototype), bot, Object.fromEntries(set));
}

/** What `before` held in each field that `input` set and `current` still shows: the input that puts them back. */
function inputRestoring(
  before: BotEntity,
  current: BotEntity,
  input: UpdateBotInput,
): UpdateBotInput {
  const keys = (Object.keys(input) as (keyof UpdateBotInput)[]).filter(
    (key) => current[key] === input[key],
  );
  return Object.fromEntries(keys.map((key) => [key, before[key]]));
}

const PICK = ['bot-pick'];

/** How many picks for the bot are not answered yet, the one being settled included. */
function picksPending(queryClient: QueryClient, id: string): number {
  return queryClient.isMutating({
    mutationKey: PICK,
    predicate: ({ state }) => (state.variables as UpdateBotVariables | undefined)?.id === id,
  });
}

interface UpdateBotContext {
  previous?: BotEntity;
}

/**
 * {@link useUpdateBot} for a pick that shows at once (the composer's chips, the panel's approval level):
 * the bot's detail takes the picked fields before the request goes. The picks go
 * one after the other, and an answer is drawn only once no later pick waits
 * behind it. A refusal puts back the fields that still show this pick, and the
 * bot is read again, as what they showed before may be a pick refused too.
 * With the connection down it fails at once: waiting, the pick would stay drawn
 * with the bot still on the old one.
 */
export function useUpdateBotOptimistically(
  options?: Omit<
    UseMutationOptions<BotEntity, Error, UpdateBotVariables, UpdateBotContext>,
    'onMutate'
  >,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationKey: PICK,
    scope: { id: 'bot-pick' },
    mutationFn: ({ id, input }: UpdateBotVariables) => app.bots.update(id, input),
    ...withCacheOnSuccess(options, async (saved, { id, input }) => {
      if (picksPending(queryClient, id) > 1) settleLevel(queryClient, id, input);
      else await settleUpdate(queryClient, saved, input);
    }),
    onMutate: async ({ id, input }: UpdateBotVariables): Promise<UpdateBotContext> => {
      // Written before anything is awaited; cancelling first reverts a read on
      // its way, so it cannot land over the pick.
      const cancelled = queryClient.cancelQueries({ queryKey: botsKeys.detail(id), exact: true });
      const previous = queryClient.getQueryData<BotEntity>(botsKeys.detail(id));
      if (previous) queryClient.setQueryData(botsKeys.detail(id), withInput(previous, input));
      await cancelled;
      return { previous };
    },
    onError: (error, variables, context, mutation) => {
      const previous = context?.previous;
      if (previous) {
        queryClient.setQueryData<BotEntity>(
          botsKeys.detail(variables.id),
          (current) =>
            current && withInput(current, inputRestoring(previous, current, variables.input)),
        );
        void queryClient.invalidateQueries({
          queryKey: botsKeys.detail(variables.id),
          exact: true,
        });
      }
      return options?.onError?.(error, variables, context, mutation);
    },
  });
}

/** Delete: the bot, its documents and its memory. */
export const useDeleteBot = mutation<void, string>({
  run: (app, id) => app.bots.remove(id),
  update: (queryClient, _data, id) => dropBot(queryClient, id),
});

/** A new group, first in the sidebar's list, as the API lists them. */
export const useCreateBotGroup = mutation<BotGroupEntity, string>({
  run: (app, name) => app.bots.createGroup(name),
  update: (queryClient, added) => settleGroups(queryClient, (rows) => [added, ...rows]),
});

export interface RenameBotGroupVariables {
  id: string;
  name: string;
}

export const useRenameBotGroup = mutation<BotGroupEntity, RenameBotGroupVariables>({
  run: (app, { id, name }) => app.bots.renameGroup(id, name),
  update: (queryClient, saved) => settleGroups(queryClient, replaced(saved)),
});

export interface MoveBotGroupVariables {
  id: string;
  position: number;
}

/** A group dragged to another place: the others close up around it, so the groups are read again. */
export const useMoveBotGroup = mutation<BotGroupEntity, MoveBotGroupVariables>({
  run: (app, { id, position }) => app.bots.moveGroup(id, position),
  update: async (queryClient, saved) => {
    settleGroups(queryClient, replaced(saved));
    await queryClient.invalidateQueries({ queryKey: botsKeys.groupList() });
  },
});

/** Its bots stay, ungrouped after the bots already there, so the bots are read again. */
export const useDeleteBotGroup = mutation<void, string>({
  run: (app, id) => app.bots.removeGroup(id),
  update: async (queryClient, _data, id) => {
    settleGroups(queryClient, without(id));
    await queryClient.invalidateQueries({ queryKey: botsKeys.lists() });
    await queryClient.invalidateQueries({ queryKey: botsKeys.details() });
  },
});

export interface SaveBotDocumentVariables {
  id: string;
  name: BotDocumentName;
  input: SaveBotDocumentInput;
}

/**
 * Save revision. A save over a revision somebody else saved since is refused
 * (`conflictRevision` reads the revision it is at), and the documents
 * are left as they are until the editor asks for them again. With the
 * connection down it fails at once and says so: waiting for it, a save would
 * read as on its way, and again after a reload, with nothing sending it.
 */
export const useSaveBotDocument = mutation<BotDocumentEntity, SaveBotDocumentVariables>({
  networkMode: 'always',
  run: (app, { id, name, input }) => app.bots.saveDocument(id, name, input),
  update: (queryClient, saved, { id }) => settleDocument(queryClient, id, saved),
});

/**
 * {@link useSaveBotDocument} for one file, and whether a save sent through
 * here is on its way: one begun by an editor that has closed since counts too.
 */
export function useBotDocumentSave(id: string, name: BotDocumentName) {
  const mutationKey = botsKeys.documentSave(id, name);
  const save = useSaveBotDocument({ mutationKey });
  const saving = useIsMutating({ mutationKey }) > 0;
  return { save, saving };
}

export interface RevertBotDocumentVariables {
  id: string;
  name: BotDocumentName;
  revision: number;
}

/** Fails at once with the connection down, or it would land later over what was typed since. */
export const useRevertBotDocument = mutation<BotDocumentEntity, RevertBotDocumentVariables>({
  networkMode: 'always',
  run: (app, { id, name, revision }) => app.bots.revert(id, name, revision),
  update: (queryClient, saved, { id }) => settleDocument(queryClient, id, saved),
});

/**
 * The editor's Reload after a conflict: the pair as it is now, and its
 * histories. With `throwOnError` it says when they could not be read, for a
 * caller that gives something up for them.
 */
export function useReloadBotDocuments() {
  const queryClient = useQueryClient();
  return (id: string, { throwOnError = false } = {}) =>
    queryClient.invalidateQueries({ queryKey: botsKeys.documents(id) }, { throwOnError });
}

export interface AddBotFactVariables {
  id: string;
  content: string;
}

export const useAddBotFact = mutation<BotMemoryFactEntity, AddBotFactVariables>({
  run: (app, { id, content }) => app.bots.addFact(id, content),
  update: (queryClient, added, { id }) => settleFacts(queryClient, id, (rows) => [added, ...rows]),
});

export interface UpdateBotFactVariables extends UpdateBotFactInput {
  id: string;
  factId: string;
}

export const useUpdateBotFact = mutation<BotMemoryFactEntity, UpdateBotFactVariables>({
  run: (app, { id, factId, ...change }) => app.bots.updateFact(id, factId, change),
  update: (queryClient, saved, { id, scope }) => {
    settleFacts(queryClient, id, replaced(saved));
    return saved.scope === 'person' || scope ? refreshSharedMemory(queryClient) : undefined;
  },
});

/** The list after a save, in the order the API reads it in from then on. */
function withSaved(
  facts: readonly BotMemoryFactEntity[],
  saved: readonly BotMemoryFactEntity[],
  { changed, added, removed }: SaveBotMemoryDto,
): BotMemoryFactEntity[] {
  const gone = new Set(removed.map(({ id }) => id));
  const listed = new Set(facts.map(({ id }) => id));
  const now = new Map(saved.map((fact) => [fact.id, fact]));
  const kept = [
    ...saved.filter(({ id }) => !listed.has(id)),
    ...facts.filter(({ id }) => !gone.has(id)).map((fact) => now.get(fact.id) ?? fact),
  ];
  return linesInPlace(
    kept,
    [...changed, ...added].flatMap(({ id, after }) => (after === undefined ? [] : { id, after })),
  );
}

export interface SaveBotMemoryVariables {
  id: string;
  save: SaveBotMemoryDto;
}

/**
 * The memory saved as one document. The answer is the facts it changed and
 * added, put in the list as they are now; a read that was under way is made
 * again, since it may be older. A fact shared with the person's other bots,
 * before the save or after it, is read again there.
 */
const useSaveBotMemory = mutation<BotMemoryFactEntity[], SaveBotMemoryVariables>({
  networkMode: 'always',
  run: (app, { id, save }) => app.bots.saveMemory(id, save),
  update: async (queryClient, saved, { id, save }) => {
    const list = { queryKey: botsKeys.memoryList(id), exact: true };
    const touched = [...save.changed, ...save.removed];
    const shared =
      touched.some((line) => isSharedFact(queryClient, id, line.id)) ||
      saved.some((fact) => fact.scope === 'person');
    const reading = queryClient.isFetching(list) > 0;
    await queryClient.cancelQueries(list);
    queryClient.setQueryData<BotMemoryFactEntity[]>(
      list.queryKey,
      (facts) => facts && withSaved(facts, saved, save),
    );
    if (reading) void queryClient.invalidateQueries(list);
    if (shared) await refreshSharedMemory(queryClient);
  },
});

/** The save, and whether one is on its way: one begun by an editor that has closed since counts too. */
export function useBotMemorySave(id: string) {
  const mutationKey = botsKeys.memorySave(id);
  const save = useSaveBotMemory({ mutationKey });
  const saving = useIsMutating({ mutationKey }) > 0;
  const queryClient = useQueryClient();
  /** The facts as last read, which a list read while the save was on its way has replaced. */
  const lastRead = () => queryClient.getQueryData<BotMemoryFactEntity[]>(botsKeys.memoryList(id));
  return { save, saving, lastRead };
}

/** What the bot remembers now, after a save that was refused; rejects when it could not be read. */
export function useReloadBotMemory() {
  const queryClient = useQueryClient();
  return async (id: string): Promise<BotMemoryFactEntity[]> => {
    const queryKey = botsKeys.memoryList(id);
    await queryClient.invalidateQueries({ queryKey, exact: true }, { throwOnError: true });
    return queryClient.getQueryData<BotMemoryFactEntity[]>(queryKey) ?? [];
  };
}

export interface DeleteBotFactVariables {
  id: string;
  factId: string;
}

export const useDeleteBotFact = mutation<void, DeleteBotFactVariables>({
  run: (app, { id, factId }) => app.bots.removeFact(id, factId),
  update: (queryClient, _data, { id, factId }) => {
    const shared = isSharedFact(queryClient, id, factId);
    settleFacts(queryClient, id, without(factId));
    return shared ? refreshSharedMemory(queryClient) : undefined;
  },
});

/** Write what the reader says about themselves; every bot of theirs reads it from its next turn. */
export const useSavePersonAbout = mutation<PersonAbout, string>({
  run: (app, about) => app.bots.saveAbout(about),
  update: (queryClient, saved) => {
    queryClient.setQueryData<PersonAbout>(botsKeys.personAbout(), saved);
  },
});

/** Forget everything the bot keeps: not its soul and instructions, nor the facts another bot shares with it. */
export const useClearBotMemory = mutation<void, string>({
  run: (app, id) => app.bots.clearMemory(id),
  update: (queryClient, _data, id) => {
    const shared = queryClient
      .getQueryData<BotMemoryFactEntity[]>(botsKeys.memoryList(id))
      ?.some((row) => row.scope === 'person' && row.botId === id);
    settleFacts(queryClient, id, (facts) => facts.filter((fact) => fact.botId !== id));
    return shared ? refreshSharedMemory(queryClient) : undefined;
  },
});
