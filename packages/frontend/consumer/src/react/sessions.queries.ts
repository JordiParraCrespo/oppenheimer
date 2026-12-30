'use client';

import {
  useQueries,
  useQuery,
  useSuspenseQueries,
  useSuspenseQuery,
  withCacheOnSuccess,
} from '@oppenheimer/frontend-core/react';
import type { AnswerSessionDecisionDto } from '@oppenheimer/shared/schemas/session-decision';
import type { PutSessionShareDto } from '@oppenheimer/shared/schemas/session-share';
import {
  type QueryClient,
  skipToken,
  type UseMutationOptions,
  type UseQueryOptions,
  type UseQueryResult,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useRef } from 'react';
import { missingProjectIds } from '../modules/projects/project.entity';
import type {
  CreateSessionInput,
  OpenedSessionWindow,
  OpenSessionWindowInput,
  PrepareSessionInput,
  SessionAttachment,
  SessionEntity,
  SessionPorts,
  SessionPreview,
  SessionShare,
  SessionWindow,
  SessionWindows,
  SharedSession,
  StartCloudSessionInput,
} from '../modules/sessions/session.entity';
import {
  deriveSessionStartProgress,
  type SessionFirstTask,
  type SessionStartEntry,
  type SessionStartProgress,
} from '../modules/sessions/session-steps';
import { settleEach } from '../modules/sessions/settle-each';
import type { StartLogReadState } from '../modules/sessions/start-log-stall';
import { useConsumerApp } from './context';
import { useHostListQuery } from './hosts.queries';
import {
  CLOSE_WATCH_MS,
  eitherPoll,
  type PollKeys,
  RESTART_WATCH_MS,
  usePollWhile,
} from './live-poll';
import { mutation } from './mutation';
import { useProjectListQuery, useProjectsByIds } from './projects.queries';
import { seedDetails } from './seed-details';
import { sessionsKeys } from './sessions.keys';

/**
 * The sessions a console asked to close and has not yet seen resolve, each
 * with the timer that ends its watch — per `QueryClient`, so the watch lives
 * and dies with the cache it keeps polling, and two clients never share one.
 *
 * A close is answered by the host, not by the request, so the row stays `open`
 * for a beat after Delete. The list leaves a watched row out from the click
 * (the reader asked for it gone, and an online host answers in seconds) and
 * polls on `LIVE_POLL.sessionStarting` until the host resolves it.
 *
 * The watch ends early when there is nothing to wait for: the API answers that
 * the host is offline, or a read shows the host refused the close. It ends
 * anyway after {@link CLOSE_WATCH_MS}. A row that comes back is never back as
 * it was: the API folds the close it still owes its host (`closeRequest`,
 * drawn as "Deleting…" and sent again when the host reconnects) and the host's
 * refusal (`closeRefusal`), so the reader sees why it is still there.
 */
const closeWatches = new WeakMap<QueryClient, Map<string, ReturnType<typeof setTimeout>>>();

function closesOf(queryClient: QueryClient): Map<string, ReturnType<typeof setTimeout>> {
  let watches = closeWatches.get(queryClient);
  if (!watches) {
    watches = new Map();
    closeWatches.set(queryClient, watches);
  }
  return watches;
}

/** Watch a close; asking again restarts the watch rather than adding a second. */
function watchClose(queryClient: QueryClient, id: string): void {
  const watches = closesOf(queryClient);
  clearTimeout(watches.get(id));
  watches.set(
    id,
    setTimeout(() => {
      watches.delete(id);
      void queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
    }, CLOSE_WATCH_MS),
  );
}

function unwatchClose(queryClient: QueryClient, id: string): void {
  const watches = closesOf(queryClient);
  clearTimeout(watches.get(id));
  watches.delete(id);
}

/**
 * Sessions whose restart this console asked for and whose host has not
 * answered yet. The same shape as the close watch above, and for the same
 * reason: the row does not move until the host moves it.
 */
const restartWatches = new WeakMap<QueryClient, Map<string, ReturnType<typeof setTimeout>>>();

function restartsOf(queryClient: QueryClient): Map<string, ReturnType<typeof setTimeout>> {
  let watches = restartWatches.get(queryClient);
  if (!watches) {
    watches = new Map();
    restartWatches.set(queryClient, watches);
  }
  return watches;
}

function watchRestart(queryClient: QueryClient, id: string): void {
  const watches = restartsOf(queryClient);
  clearTimeout(watches.get(id));
  watches.set(
    id,
    setTimeout(() => watches.delete(id), RESTART_WATCH_MS),
  );
}

function unwatchRestart(queryClient: QueryClient, id: string): void {
  const watches = restartsOf(queryClient);
  clearTimeout(watches.get(id));
  watches.delete(id);
}

/**
 * The sessions in the caller's workspace: the sidebar and the sessions list.
 *
 * A resolved session is a tombstone the API keeps so its directory and branch
 * are never reissued; the list asks the API to leave it out
 * (`SessionsRepository.findAll`). A close this console watched that ends with
 * its row gone re-reads that one session's detail, for a screen that has it
 * open. It polls while a row is starting or a close this console asked for has
 * not resolved.
 *
 * Each row is also written to that session's detail, so opening a session from
 * the list renders on the click; a detail read after this list was asked for
 * is as new or newer, and is left alone.
 *
 * Pass `select` to subscribe to less than the whole list, so a screen that only
 * asks whether any exist does not re-render on every poll.
 */
export function useSessions<TData = SessionEntity[]>(
  options?: Omit<UseQueryOptions<SessionEntity[], Error, TData>, 'queryKey' | 'queryFn'>,
) {
  return useQuery<SessionEntity[], Error, TData>({
    ...useSessionListQuery(),
    ...options,
    ...useSessionListPoll(),
  });
}

/**
 * The sidebar's three reads under a Suspense `QueryState`: the sessions, the
 * projects they are grouped under and the hosts a facet names. They fetch side
 * by side and the sidebar suspends until all three have answered; `error` is
 * the first refetch that failed over data already drawn.
 */
export function useSuspenseSessionsSidebar() {
  const [sessions, projects, hosts] = useSuspenseQueries({
    queries: [
      { ...useSessionListQuery(), ...useSessionListPoll() },
      useProjectListQuery(),
      useHostListQuery(),
    ],
  });
  // A session filed under a project past the walk of every project keeps its group.
  const far = useProjectsByIds(
    missingProjectIds(
      sessions.data.map((session) => session.projectId),
      projects.data.items,
    ),
  );
  return {
    sessions: sessions.data,
    projects: [...projects.data.items, ...(far.data ?? [])],
    hosts: hosts.data,
    error: sessions.error ?? projects.error ?? hosts.error ?? far.error,
    /** Asks again for each read that failed, the projects past the walk included. */
    retry: () => {
      for (const read of [sessions, projects, hosts, far]) if (read.isError) void read.refetch();
    },
  };
}

/** The sessions read, for both hooks over it: the key, and a fetch that fills each detail. */
export function useSessionListQuery() {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return {
    queryKey: sessionsKeys.list(),
    queryFn: async () => {
      const askedAt = Date.now();
      const sessions = await app.sessions.findAll();
      seedDetails(queryClient, sessions, sessionsKeys.detail, askedAt);
      const closing = closesOf(queryClient);
      for (const id of closing.keys()) {
        const row = sessions.find((session) => session.id === id);
        // Resolved, or refused by its host: either way the host has answered,
        // and a refused row comes back saying so.
        if (!row || row.closeRefusal) unwatchClose(queryClient, id);
        if (!row) {
          void queryClient.invalidateQueries({ queryKey: sessionsKeys.detail(id) });
        }
      }
      return sessions.filter((session) => !closing.has(session.id));
    },
  };
}

/**
 * Over the query's own rows, before any caller's `select`. Two polls, the
 * faster answering: a row being built or deleted, which stands down while
 * the workspace event stream carries every change to these rows, and a
 * cloud session whose vendor is still working, which the stream never
 * carries (`cloudSession`).
 */
export function useSessionListPoll() {
  const queryClient = useQueryClient();
  const starting = usePollWhile<SessionEntity[]>(
    'sessionStarting',
    sessionsKeys.list(),
    (rows) =>
      closesOf(queryClient).size > 0 || (rows?.some((session) => session.isProvisioning) ?? false),
  );
  const cloud = usePollWhile<SessionEntity[]>(
    'cloudSession',
    sessionsKeys.list(),
    (rows) => rows?.some((session) => session.isCloudWorking) ?? false,
  );
  return eitherPoll(starting, cloud);
}

/**
 * One session under a Suspense `QueryState`, polling while it is being
 * prepared or a restart is watched; `data` is always the session. A 404 is
 * the boundary's first failure, which the screen says as "not found".
 */
export function useSuspenseSession(id: string) {
  return useSuspenseQuery<SessionEntity, Error>({
    ...useSessionDetailQuery(id),
    ...useSessionPoll(id),
  });
}

/**
 * One session where its read draws no loading or failure of its own: the
 * tab of the session on screen, which the page's own read keeps fresh. It
 * shares that read's cache, so it costs nothing once the page has it.
 */
export function useSession(id: string) {
  return useQuery<SessionEntity, Error>(useSessionDetailQuery(id));
}

/**
 * Sessions by id, closed ones included, where the live list leaves those out:
 * the ones a task links to. Each is its own detail read, which the list
 * already writes for every live row, so only a closed session costs a
 * request. `error` is the first read that failed; `refetch` asks again.
 */
export function useSessionsById(ids: readonly string[]) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: sessionsKeys.detail(id),
      queryFn: () => findSession(app, queryClient, id),
    })),
    combine: (results: UseQueryResult<SessionEntity, Error>[]) => ({
      sessions: new Map(
        results.flatMap((result) => (result.data ? [[result.data.id, result.data] as const] : [])),
      ),
      pending: results.some((result) => result.isPending && !result.isError),
      error: results.find((result) => result.error)?.error ?? null,
      refetch: () => {
        for (const result of results) if (result.isError) void result.refetch();
      },
    }),
  });
}

/**
 * The share dialog's three reads under a Suspense `QueryState`: the session
 * (its name and host), its share, and the hosts its host is named from,
 * fetched side by side. `error` is the first refetch that failed over data
 * already drawn.
 */
export function useSuspenseSessionShare(sessionId: string) {
  const [session, share, hosts] = useSuspenseQueries({
    queries: [
      { ...useSessionDetailQuery(sessionId), ...useSessionPoll(sessionId) },
      useSessionShareQuery(sessionId),
      useHostListQuery(),
    ],
  });
  return {
    session: session.data,
    share: share.data,
    hosts: hosts.data,
    error: session.error ?? share.error ?? hosts.error,
  };
}

/** One session's read, for the Suspense hooks over it: the key and the fetch, once. */
function useSessionDetailQuery(id: string) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return {
    queryKey: sessionsKeys.detail(id),
    queryFn: () => findSession(app, queryClient, id),
  };
}

async function findSession(
  app: ReturnType<typeof useConsumerApp>,
  queryClient: QueryClient,
  id: string,
) {
  const session = await app.sessions.findById(id);
  // The host answered: the terminal is back, or the session is gone from its
  // host and was closed instead. Either way, stop watching.
  if (session.isLive || session.isResolved) unwatchRestart(queryClient, id);
  return session;
}

/** A session polls while it is being prepared, or while a restart is being watched. */
function useSessionPoll(id: string) {
  const queryClient = useQueryClient();
  const opening = usePollWhile<SessionEntity>(
    'sessionOpening',
    sessionsKeys.detail(id),
    (session) =>
      (!session?.isCloud && (session?.isProvisioning ?? false)) || restartsOf(queryClient).has(id),
  );
  // A cloud session's page follows its vendor's run, which no host reports.
  const cloud = usePollWhile<SessionEntity>(
    'cloudSession',
    sessionsKeys.detail(id),
    (session) => session?.isCloudWorking ?? false,
  );
  return eitherPoll(opening, cloud);
}

/**
 * Refetch one session now. Its detail query has no polling of its own once it
 * is live, so a screen that learns the row changed under it — a terminal
 * whose stream ended — asks here rather than reaching into the query cache.
 */
export function useInvalidateSession(id: string): () => void {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: sessionsKeys.detail(id) });
}

/**
 * How a session's start is going: the steps the host reported, and its reason
 * when the start failed.
 *
 * It reads while the session is starting, at the row's own pace, and stops the
 * moment the log says how the start ended. A failed row keeps reading until the
 * log carries the host's reason, which can land a read after the row turned
 * `failed`. A live or finished session never reads it at all.
 *
 * Whether to read is a condition on when, so it is `enabled`, never a
 * `skipToken`: the session screen and its start pane observe the one query,
 * which keeps the options of whichever observer set them last, and a refresh
 * of the session's prefix fetches with those. A `skipToken` left there by the
 * idle observer rejected that fetch with "Missing queryFn" while the pane read.
 */
export function useSessionStartProgress(
  id: string | undefined,
  { starting, failed }: { starting: boolean; failed: boolean },
  options?: Omit<UseQueryOptions<SessionStartProgress, Error>, 'queryKey' | 'queryFn' | PollKeys>,
) {
  const app = useConsumerApp();
  const when = { ...options, enabled: starting || failed ? (options?.enabled ?? true) : false };

  return useQuery({
    queryKey: sessionsKeys.start(id, failed),
    queryFn: id ? () => app.sessions.startProgress(id, { failed }) : skipToken,
    ...when,
    ...usePollWhile<SessionStartProgress>(
      'sessionOpening',
      sessionsKeys.start(id, failed),
      (progress) => !progress?.settled,
    ),
  });
}

/** How a session's start stands, for the pane that draws it (`useSessionOpening`). */
export interface SessionOpening {
  /** The agent is not running yet: the row reads `starting`, or `open` with steps still to land. */
  opening: boolean;
  /** The start as last read, once it is over too; undefined for a session whose log nobody asked for. */
  progress: SessionStartProgress | undefined;
  /** How reading it goes, for whoever draws it to say that it stalled. */
  read: StartLogReadState;
}

/**
 * Whether a session is still opening, and how its start goes. A row that reads
 * `starting` is, and its log is read; so is one this console watched start
 * whose row reads `open` but whose agent step has not landed.
 *
 * `session.started` means the session's pane exists, which the host makes
 * before the clone, so the row turns `open` while the repository and the agent
 * are still on their way. The terminal would show a shell waiting in an empty
 * directory; the start, still on its way, is the truer picture.
 *
 * Of the rows that read `open`, it holds only a start this cache watched: it
 * sent the create, or read the log while the row was `starting`. Any other goes
 * straight to its chat or terminal without reading the log, unless the caller
 * has a reason to doubt that it is up (`ask`). That read is one of its
 * own, so it never counts as a start this cache watched, and it holds the
 * session, and polls, only while the log names a step still on its way.
 */
export function useSessionOpening(
  session: SessionEntity | undefined,
  { ask = false }: { ask?: boolean } = {},
): SessionOpening {
  const live = session?.isLive ?? false;
  // One launched at its vendor is followed there: no host logs its start.
  const preparing = Boolean(session?.isProvisioning && !session.cloud);
  // Watched means the log has data in the cache: the create seeded it, or it
  // was read while the row was `starting`. Read through the observer, not the cache, so the
  // answer follows the query rather than whichever render read it first.
  const watched = useSessionStartProgress(
    session?.id,
    { starting: live || preparing, failed: false },
    { enabled: (query) => preparing || query.state.data !== undefined },
  );
  const { data } = watched;
  const asking = live && ask && data === undefined;
  const asked = useStartAsked(session?.id, asking);
  if (preparing || data !== undefined) {
    return { opening: preparing || (live && !data?.settled), progress: data, read: watched };
  }
  return {
    opening: asking && startUnderWay(asked.data),
    progress: asked.data,
    read: asked,
  };
}

/** The log of a start nobody here watched, read only while `asking`. */
function useStartAsked(id: string | undefined, asking: boolean) {
  const app = useConsumerApp();
  return useQuery({
    queryKey: sessionsKeys.startAsked(id),
    queryFn: id && asking ? () => app.sessions.startProgress(id, { failed: false }) : skipToken,
    ...usePollWhile<SessionStartProgress>(
      'sessionOpening',
      sessionsKeys.startAsked(id),
      startUnderWay,
    ),
  });
}

/** The log names a step and not yet the end. One that names none was cut, and says nothing. */
function startUnderWay(progress: SessionStartProgress | undefined): boolean {
  if (!progress || progress.settled) return false;
  return progress.steps.some((step) => step.state !== 'pending');
}

/**
 * This console watches the start it sent ({@link useSessionOpening}), so the
 * session's pane stays on its start until the agent runs. The row can read
 * `open` before the start pane ever mounts, since the host makes the pane
 * first, so the watch begins with the answer to the create and not with the
 * pane. Stale from the outset, so the first reader fetches the log at once.
 * A create and Try again call it; any other start is read off its log.
 *
 * `known` is what the log will say that this console knows already, such as
 * what the session was started on, so the pane draws it on its first frame
 * rather than once the log answers.
 */
export function watchSessionStart(
  queryClient: QueryClient,
  sessionId: string,
  known: readonly SessionStartEntry[] = [],
): void {
  queryClient.setQueryData(
    sessionsKeys.start(sessionId, false),
    deriveSessionStartProgress(known, { failed: false }),
    { updatedAt: 0 },
  );
}

/** What a session was started on, as its log's `prompt.first` will say it. */
function taskEntry(task: SessionFirstTask): SessionStartEntry[] {
  return [{ seq: 0, kind: 'task', task }];
}

export interface CreateSessionVariables {
  input: CreateSessionInput;
  /**
   * The caller's `Idempotency-Key`. It belongs to the **attempt**, not to this
   * hook: only the screen holding the draft knows that a second press after a
   * lost response is the same attempt, so it mints the key and keeps it until
   * one succeeds.
   */
  idempotencyKey: string;
}

export const useCreateSession = mutation<SessionEntity, CreateSessionVariables>({
  run: (app, { input, idempotencyKey }) => app.sessions.create(input, idempotencyKey),
  update: (queryClient, session, { input }) => {
    // The row the API just answered with, put where the session screen reads
    // it. Without this the screen the caller navigates to opens `pending`,
    // draws its skeleton and fetches the session it was handed a moment ago:
    // a round trip on the critical path between pressing send and the
    // terminal mounting, which is the one stretch a reader is watching. Every
    // other session mutation already seeds it ({@link useSessionPatch});
    // create was the one that did not.
    queryClient.setQueryData(sessionsKeys.detail(session.id), session);
    const { prompt, attachmentIds } = input;
    watchSessionStart(
      queryClient,
      session.id,
      prompt ? taskEntry({ text: prompt, files: attachmentIds?.length ?? 0 }) : [],
    );
    queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
  },
});

export interface StartCloudSessionVariables {
  input: StartCloudSessionInput;
  /** One per send, kept across its retries, so a retry returns the session already started. */
  idempotencyKey: string;
}

/**
 * Starts a session in a vendor's cloud. The answer is the session, listed at
 * once with the others; its row opens the vendor's page.
 */
export const useStartCloudSession = mutation<SessionEntity, StartCloudSessionVariables>({
  run: (app, { input, idempotencyKey }) => app.sessions.startCloud(input, idempotencyKey),
  update: (queryClient, session) => {
    queryClient.setQueryData(sessionsKeys.detail(session.id), session);
    return queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
  },
});

/**
 * Gets a host ready for the session New session is composing: the draft's
 * repository cloned or fetched there and a spare worktree made, so pressing
 * send cuts a branch from a checkout that already exists. Nothing is cached:
 * the answer is only whether the host was told.
 */
export const usePrepareSession = mutation<string[], PrepareSessionInput>({
  run: (app, input) => app.sessions.prepare(input),
});

export interface RenameSessionVariables {
  id: string;
  name: string;
}

export interface SetSessionHiddenVariables {
  id: string;
  hidden: boolean;
}

export interface MoveSessionVariables {
  id: string;
  projectId: string;
}

/**
 * A write to one session's row that the API answers with the row: the detail
 * takes the answer and the list is re-read.
 */
function useSessionPatch<TVariables>(
  patch: (app: ReturnType<typeof useConsumerApp>, variables: TVariables) => Promise<SessionEntity>,
  options?: UseMutationOptions<SessionEntity, Error, TVariables>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (variables: TVariables) => patch(app, variables),
    // Pending until the lists have refetched, so a reader drawing the write
    // while it is in flight (a moved row) hands over to a list that has it.
    ...withCacheOnSuccess(options, (session) => {
      queryClient.setQueryData(sessionsKeys.detail(session.id), session);
      return queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
    }),
  });
}

export function useRenameSession(
  options?: UseMutationOptions<SessionEntity, Error, RenameSessionVariables>,
) {
  return useSessionPatch(({ sessions }, { id, name }) => sessions.rename(id, name), options);
}

export interface SetSessionsHiddenVariables {
  ids: readonly string[];
  hidden: boolean;
}

/** What a write to several sessions left: the rows it changed, the ids it could not, and why the first one failed. */
export interface SessionsWriteResult {
  changed: SessionEntity[];
  failed: string[];
  reason: Error | null;
}

/**
 * Hide several sessions, or show them again (a sidebar group's Hide all).
 * The writes are one `settleEach`, so they go out a few at a time, and the
 * lists are re-read once, when the last has answered: one re-read per row
 * would read every page of the list once for each session and spend the
 * API's per-minute allowance on reads. The mutation resolves either way; the
 * result names what landed and what did not.
 */
export function useSetSessionsHidden(
  options?: UseMutationOptions<SessionsWriteResult, Error, SetSessionsHiddenVariables>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ ids, hidden }: SetSessionsHiddenVariables) => {
      const changed: SessionEntity[] = [];
      const { failed, reason } = await settleEach(ids, async (id) => {
        changed.push(await app.sessions.setHidden(id, hidden));
      });
      return { changed, failed, reason };
    },
    ...withCacheOnSuccess(options, (result) => {
      for (const session of result.changed) {
        queryClient.setQueryData(sessionsKeys.detail(session.id), session);
      }
      return result.changed.length > 0
        ? queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() })
        : undefined;
    }),
  });
}

/** Hide a session from the sidebar, or show it again; every list takes the answered row. */
export function useSetSessionHidden(
  options?: UseMutationOptions<SessionEntity, Error, SetSessionHiddenVariables>,
) {
  return useSessionPatch(({ sessions }, { id, hidden }) => sessions.setHidden(id, hidden), options);
}

/**
 * Read what a session's last turn left. The session falls to `idle` on the
 * click, in its detail and in every list, before the API answers: the
 * sidebar's dot goes the moment the reader opens it. A refused read puts back
 * each row it changed that nothing has changed since, then reads them again:
 * an API that cannot be reached cannot answer that read either, and the
 * session must stay unread for the pane to try again.
 */
export function useAcknowledgeSessionReport(
  options?: UseMutationOptions<SessionEntity, Error, string>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => app.sessions.acknowledgeReport(id),
    ...withCacheOnSuccess(options, (session) => {
      queryClient.setQueryData(sessionsKeys.detail(session.id), session);
      return queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
    }),
    onMutate: async (id, context) => {
      // A list read already in flight answers from before the read was
      // recorded, and would put the dot back. The detail's is left to land: a
      // pane may be suspended on it, and the answer overwrites it. A list's
      // first read is left to land too: called off, the sidebar would wait a
      // second round trip for rows that have no dot to put back yet.
      await queryClient.cancelQueries({
        queryKey: sessionsKeys.lists(),
        predicate: (query) => query.state.data !== undefined,
      });
      // Each row written, and the row it replaced.
      const written = new Map<SessionEntity, SessionEntity>();
      const read = (row: SessionEntity) => {
        if (row.state !== 'ready-for-review') return row;
        const next = row.with({ state: 'idle' });
        written.set(next, row);
        return next;
      };
      queryClient.setQueryData<SessionEntity>(sessionsKeys.detail(id), (row) =>
        row ? read(row) : row,
      );
      queryClient.setQueriesData<SessionEntity[]>({ queryKey: sessionsKeys.lists() }, (rows) =>
        rows?.map((row) => (row.id === id ? read(row) : row)),
      );
      await options?.onMutate?.(id, context);
      return { written };
    },
    onError: (error, id, context, mutation) => {
      const written = (context as { written?: Map<SessionEntity, SessionEntity> } | undefined)
        ?.written;
      const back = (row: SessionEntity) => written?.get(row) ?? row;
      queryClient.setQueryData<SessionEntity>(sessionsKeys.detail(id), (row) =>
        row ? back(row) : row,
      );
      queryClient.setQueriesData<SessionEntity[]>({ queryKey: sessionsKeys.lists() }, (rows) =>
        rows?.map(back),
      );
      void queryClient.invalidateQueries({ queryKey: sessionsKeys.detail(id) });
      void queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
      return options?.onError?.(error, id, context, mutation);
    },
  });
}

export function useMoveSession(
  options?: UseMutationOptions<SessionEntity, Error, MoveSessionVariables>,
) {
  return useSessionPatch(
    ({ sessions }, { id, projectId }) => sessions.move(id, projectId),
    options,
  );
}

export interface AnswerSessionDecisionVariables {
  sessionId: string;
  /** `{ id, answers }` for a question, `{ id, option }` for a permission. */
  answer: AnswerSessionDecisionDto;
}

/** The API's refusal of an answer to a decision that is no longer the pending one. */
const DECISION_STALE = 'SESSIONS_032';

/**
 * Answer what a session's agent waits on, from outside its terminal (the
 * Inbox): the API types the keys and clears the decision. The row the API
 * answers replaces the session's in every list at once, so what drew the
 * decision stops drawing it, and the lists are read again behind it. An
 * answer refused as stale (answered elsewhere, or the agent asks something
 * else now) reads the session again, so the new decision shows.
 */
export function useAnswerSessionDecision(
  options?: UseMutationOptions<SessionEntity, Error, AnswerSessionDecisionVariables>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ sessionId, answer }: AnswerSessionDecisionVariables) =>
      app.sessions.answerDecision(sessionId, answer),
    ...withCacheOnSuccess(options, (session) => {
      queryClient.setQueryData(sessionsKeys.detail(session.id), session);
      queryClient.setQueriesData<SessionEntity[]>({ queryKey: sessionsKeys.lists() }, (rows) =>
        rows?.map((row) => (row.id === session.id ? session : row)),
      );
      void queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
    }),
    onError: (error, variables, context, mutation) => {
      if ((error as { code?: string }).code === DECISION_STALE) {
        void queryClient.invalidateQueries({ queryKey: sessionsKeys.detail(variables.sessionId) });
        void queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
      }
      return options?.onError?.(error, variables, context, mutation);
    },
  });
}

export interface CloseSessionVariables {
  id: string;
  acceptUnpushedWork?: boolean;
}

/**
 * Bring a stopped session's terminal back.
 *
 * The host recreates window 0 in the worktrees the session already has and
 * reopens the agent's own conversation, so the pane comes back with what was
 * said in it rather than empty. The session's own row is refreshed and the
 * lists with it: what changes is the lifecycle, which every list draws.
 */
export const useRestartSession = mutation<SessionEntity, string>({
  run: (app, id) => app.sessions.restart(id),
  update: (queryClient, session) => {
    queryClient.setQueryData(sessionsKeys.detail(session.id), session);
    queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
    // A restart is a request; the row is still stopped until the host says
    // otherwise, so the detail reads until it does.
    watchRestart(queryClient, session.id);
  },
});

/**
 * Try a failed start again. The answer is the row, `starting` again: the
 * session polls while it is provisioning, and its pane reads the log afresh
 * and draws the new attempt, on the task it was first sent.
 */
export const useRetrySession = mutation<SessionEntity, string>({
  run: (app, id) => app.sessions.retry(id),
  update: async (queryClient, session) => {
    // The row and its start's log, whose keys are under it.
    await queryClient.cancelQueries({ queryKey: sessionsKeys.detail(session.id) });
    queryClient.setQueryData(sessionsKeys.detail(session.id), session);
    // Both reads: the failed one would otherwise come back, settled and fresh,
    // if this attempt fails too, and show the last attempt's reason.
    const task = [true, false]
      .map((failed) =>
        queryClient.getQueryData<SessionStartProgress>(sessionsKeys.start(session.id, failed)),
      )
      .find((start) => start?.task)?.task;
    queryClient.removeQueries({ queryKey: sessionsKeys.starts(session.id) });
    watchSessionStart(queryClient, session.id, [
      ...(task ? taskEntry(task) : []),
      { seq: 1, kind: 'retried', at: new Date() },
    ]);
    return queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
  },
});

/**
 * Delete a session. The row leaves the lists on the click: the close is the
 * host's to carry out and can take seconds, and a reader who pressed Delete
 * is done with it. The watch ({@link closesOf}) is the one owner of that — the
 * list leaves a watched row out of every read until its host resolves it.
 *
 * Ending the watch is what brings a row back: the API refuses the close, the
 * API answers that the host is offline (the row is back at once, deleting until
 * the host reconnects and is sent the close again), the host refuses it
 * (unpushed work: the row is back with the refusal, to delete again accepting
 * the loss), or the watch runs out with the row still deleting.
 */
export function useCloseSession(
  options?: UseMutationOptions<SessionEntity, Error, CloseSessionVariables>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();

  return useMutation({
    ...withCacheOnSuccess(options, (session) => {
      queryClient.setQueryData(sessionsKeys.detail(session.id), session);
      // Nobody will answer within the watch: show the row deleting now.
      if (session.isHostOffline) {
        unwatchClose(queryClient, session.id);
        void queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
      }
    }),
    mutationFn: ({ id, acceptUnpushedWork }: CloseSessionVariables) =>
      app.sessions.close(id, acceptUnpushedWork),
    onMutate: async ({ id }) => {
      watchClose(queryClient, id);
      // A read already in flight answers from before the close was recorded,
      // and could end the watch on the last refusal this close replaces.
      await queryClient.cancelQueries({ queryKey: sessionsKeys.lists() });
      queryClient.setQueriesData<SessionEntity[]>({ queryKey: sessionsKeys.lists() }, (rows) =>
        rows?.filter((row) => row.id !== id),
      );
    },
    onError: (error, variables, context, mutation) => {
      unwatchClose(queryClient, variables.id);
      void queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
      return options?.onError?.(error, variables, context, mutation);
    },
  });
}

/**
 * Upload a file for New session's first task. Nothing is cached: what comes
 * back is the id the create names in `attachmentIds`.
 */
export const useUploadSessionAttachment = mutation<SessionAttachment, Blob>({
  run: (app, file) => app.sessions.uploadAttachment(file),
});

/**
 * Paste a file into one window's prompt. Nothing is cached and no key is
 * kept: success is the path appearing in the terminal, which the terminal
 * itself shows.
 */
export function usePasteSessionFile(
  sessionId: string,
  window = 0,
  options?: UseMutationOptions<void, Error, Blob>,
) {
  const app = useConsumerApp();
  return useMutation({
    mutationFn: (file: Blob) => app.sessions.pasteFile(sessionId, file, window),
    ...options,
  });
}

/** How a session is shared, or `null`, for the people who may manage it. */
export function useSessionShare(sessionId: string) {
  return useQuery(useSessionShareQuery(sessionId));
}

/** A session's share read, for both hooks over it: the key and the fetch, once. */
function useSessionShareQuery(sessionId: string) {
  const app = useConsumerApp();
  return {
    queryKey: sessionsKeys.share(sessionId),
    queryFn: () => app.sessions.findShare(sessionId),
  };
}

/** Seeds a session's share with what a write answered, or clears it. */
function useSetShareCache() {
  const queryClient = useQueryClient();
  return (sessionId: string, share: SessionShare | null) =>
    queryClient.setQueryData(sessionsKeys.share(sessionId), share);
}

export interface PutSessionShareVariables {
  sessionId: string;
  input: PutSessionShareDto;
}

/** Share a session, or replace how it is shared; its address stays. */
export function usePutSessionShare(
  options?: UseMutationOptions<SessionShare, Error, PutSessionShareVariables>,
) {
  const app = useConsumerApp();
  const setShare = useSetShareCache();
  return useMutation({
    mutationFn: ({ sessionId, input }: PutSessionShareVariables) =>
      app.sessions.putShare(sessionId, input),
    ...withCacheOnSuccess(options, (share, { sessionId }) => setShare(sessionId, share)),
  });
}

export interface SetSessionSharePeopleVariables {
  sessionId: string;
  people: string[];
}

/** Narrow who a `people` share names; to remove the last one, stop sharing. */
export function useSetSessionSharePeople(
  options?: UseMutationOptions<SessionShare, Error, SetSessionSharePeopleVariables>,
) {
  const app = useConsumerApp();
  const setShare = useSetShareCache();
  return useMutation({
    mutationFn: ({ sessionId, people }: SetSessionSharePeopleVariables) =>
      app.sessions.setSharePeople(sessionId, people),
    ...withCacheOnSuccess(options, (share, { sessionId }) => setShare(sessionId, share)),
  });
}

export interface StopSessionShareVariables {
  sessionId: string;
}

/** Stop sharing: the address opens nothing again. */
export function useStopSessionShare(
  options?: UseMutationOptions<void, Error, StopSessionShareVariables>,
) {
  const app = useConsumerApp();
  const setShare = useSetShareCache();
  return useMutation({
    mutationFn: ({ sessionId }: StopSessionShareVariables) => app.sessions.stopShare(sessionId),
    ...withCacheOnSuccess(options, (_result, { sessionId }) => setShare(sessionId, null)),
  });
}

/** What a share's address opens for whoever is signed in, or why it does not. */
export function useSuspenseSharedSession(slug: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<SharedSession, Error>({
    queryKey: sessionsKeys.shared(slug),
    queryFn: () => app.sessions.findSharedSession(slug),
  });
}

/**
 * The ports a session listens on, for its Browser tab: polled while the tab
 * is open, so a dev server the agent just started shows on its own. An
 * offline host, or a runner that cannot list, is the answer's `state`, not a
 * failure.
 */
export function useSuspenseSessionPorts(sessionId: string) {
  const app = useConsumerApp();
  const queryKey = sessionsKeys.ports(sessionId);
  const poll = usePollWhile<SessionPorts>('sessionPorts', queryKey, true);
  return useSuspenseQuery({
    queryKey,
    queryFn: () => app.sessions.findPorts(sessionId),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    ...poll,
  });
}

/**
 * The session's terminal windows, for its Terminal tab: window 0 the agent,
 * 1 and up the plain shells opened in its worktree. Asked of the host on
 * mount and again while it is on screen (`sessionWindows` in `LIVE_POLL`),
 * so another device's shells and a host back online show; kept in step by
 * {@link useOpenSessionWindow} and
 * {@link useCloseSessionWindow} from their answers. An offline host, or a
 * runner too old to list, is the answer's `state`, not a failure.
 */
export function useSessionWindows(sessionId: string | undefined) {
  const app = useConsumerApp();
  const queryKey = sessionsKeys.windows(sessionId);
  const poll = usePollWhile<SessionWindows>('sessionWindows', queryKey, sessionId !== undefined);
  return useQuery<SessionWindows, Error>({
    queryKey,
    queryFn: sessionId ? () => app.sessions.listWindows(sessionId) : skipToken,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    ...poll,
  });
}

/**
 * A session's agent that is not installed on its host: window 0's
 * `agentMissing`, with every window beside it, so the pane can point at the
 * shell to install in. null while the agent is there, or before the host has
 * answered. One read on mount, then a poll only while the agent is missing
 * (`agentInstall` in `LIVE_POLL`), so the pane gives way to the agent soon
 * after it is installed, and through a host that drops off for a moment. It shares {@link useSessionWindows}'s query, so the
 * side pane's Terminal tabs and this agree.
 */
export function useSessionAgentMissing(sessionId: string) {
  const app = useConsumerApp();
  const queryKey = sessionsKeys.windows(sessionId);
  // A host that drops off for a moment answers `host_offline` (or
  // `not_supported` while its runner restarts), which says nothing of the
  // agent: the poll keeps going through it if the last listing said missing,
  // or the card would not come back with the host.
  const missingWhenListed = useRef(false);
  const poll = usePollWhile<SessionWindows>('agentInstall', queryKey, (data) => {
    if (data && data.state !== 'listed') return missingWhenListed.current;
    missingWhenListed.current = Boolean(agentMissingOf(data));
    return missingWhenListed.current;
  });
  return useQuery<SessionWindows, Error, SessionAgentMissing | null>({
    queryKey,
    queryFn: () => app.sessions.listWindows(sessionId),
    select: agentMissingOf,
    retry: false,
    refetchOnWindowFocus: false,
    ...poll,
  });
}

/** What {@link useSessionAgentMissing} reads off a session's windows. */
export interface SessionAgentMissing {
  /** The command that installs the agent on the host; absent when the runner installs none. */
  install?: string;
  windows: SessionWindows['windows'];
}

function agentMissingOf(data: SessionWindows | undefined): SessionAgentMissing | null {
  const missing = data?.windows.find((window) => window.index === 0)?.agentMissing;
  if (!data || !missing) return null;
  return { ...(missing.install ? { install: missing.install } : {}), windows: data.windows };
}

/**
 * Opens a window in a session: no `agent` (or `shell`) for a plain shell, or
 * a coding agent beside the session's own in window 0, started with the
 * `model`, `effort` and `permission` picked for it, each left out the
 * session's own, and on the first `prompt` typed for it. A runner too old to start one refuses with `SESSIONS_060`.
 */
export interface OpenSessionWindowVariables extends OpenSessionWindowInput {
  sessionId: string;
}

/** Opens a shell, or a second agent, in a session; its answer is written to the session's windows. */
export const useOpenSessionWindow = mutation<OpenedSessionWindow, OpenSessionWindowVariables>({
  run: (app, { sessionId, ...input }) => app.sessions.openWindow(sessionId, input),
  update: (queryClient, opened, { sessionId }) => {
    queryClient.setQueryData<SessionWindows>(sessionsKeys.windows(sessionId), {
      state: 'listed',
      windows: opened.windows,
    });
  },
});

export interface CloseSessionWindowVariables {
  sessionId: string;
  /** The tmux window to close, from 1 up; window 0 is the agent and is refused. */
  window: number;
}

/** Closes one of a session's shells; the windows left are written to the session's windows. */
export const useCloseSessionWindow = mutation<SessionWindow[], CloseSessionWindowVariables>({
  run: (app, { sessionId, window }) => app.sessions.closeWindow(sessionId, window),
  update: (queryClient, windows, { sessionId }) => {
    queryClient.setQueryData<SessionWindows>(sessionsKeys.windows(sessionId), {
      state: 'listed',
      windows,
    });
  },
});

/**
 * Where the Browser tab frames one of the session's ports. A query, though
 * minting writes, like `useCurrentPairing`: the frame needs exactly one URL
 * per port it shows. The ticket in it is single use, so it is never
 * refetched or kept past the frame: Reload asks again with a new `opened`.
 */
export function useSuspenseSessionPreview(sessionId: string, port: number, opened: number) {
  const app = useConsumerApp();
  return useSuspenseQuery<SessionPreview>({
    queryKey: sessionsKeys.preview(sessionId, port, opened),
    queryFn: () => app.sessions.openPreview(sessionId, { port, embed: true }),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/**
 * Open in a new tab: a URL of its own for one of the session's ports, outside
 * the console's frame. Nothing cached changes.
 */
export const useOpenSessionPreviewTab = mutation<
  SessionPreview,
  { sessionId: string; port: number; path?: string }
>({
  run: (app, { sessionId, port, path }) =>
    app.sessions.openPreview(sessionId, { port, path, embed: false }),
});

/**
 * Creates the key a workspace's Claude Code cloud sessions send their chat
 * with (the setup panel on a cloud session). Its secret is only in the result.
 */
export const useCreateCloudChatKey = mutation<string, string>({
  run: ({ sessions }, organizationId) => sessions.createCloudChatKey(organizationId),
});
