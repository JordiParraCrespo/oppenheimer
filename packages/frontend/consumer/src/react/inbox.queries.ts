import { accountStorage } from '@oppenheimer/frontend-core';

('use client');

import {
  useQueries,
  useQuery,
  useSuspenseQueries,
  withCacheOnSuccess,
} from '@oppenheimer/frontend-core/react';
import {
  keepPreviousData,
  type QueryKey,
  skipToken,
  type UseMutationOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useMemo, useState, useSyncExternalStore } from 'react';
import type { RunsFilter } from '../modules/automations/automation.entity';
import {
  composeInbox,
  type InboxSources,
  type InboxView,
  inboxItemKeys,
} from '../modules/inbox/inbox-item';
import {
  type InboxMark,
  InboxMarkEntity,
  type InboxMarkLookup,
} from '../modules/inbox/inbox-mark.entity';
import type { InboxReportEntity, InboxReportWalk } from '../modules/inbox/inbox-report.entity';
import type { ProjectEntity } from '../modules/projects/project.entity';
import { automationsKeys } from './automations.keys';
import { usePendingBotApprovalsQuery } from './bot-approvals.queries';
import { useBotNoticesQuery } from './bot-notices.queries';
import { useConsumerApp } from './context';
import { inboxKeys } from './inbox.keys';
import { pollWhile } from './live-poll';
import { useProjectListQuery } from './projects.queries';
import { usePullRequestQueueQuery } from './pull-requests.queries';
import { useSessionListPoll, useSessionListQuery } from './sessions.queries';
import { useTaskListQuery } from './tasks.queries';

/**
 * The failed runs the Inbox shows: every one of the last day's (Decided 2),
 * walked page by page. One object, so its key is one key.
 */
const FAILED_RUNS: Omit<RunsFilter, 'page' | 'limit'> = { statuses: ['failed'], window: '24h' };

/**
 * The occurrences answered from this tab whose source has not caught up yet:
 * an approval decided, a pull request merged, a run started again, a
 * session's decision answered while its agent still reads as blocked until
 * its host reports. They leave the Inbox on the click; the list, its count,
 * the bar's and the rail's all read them here, so no count holds an item the
 * list no longer shows. The Inbox clears them when the reader leaves it.
 */
let answeredKeys: ReadonlySet<string> = new Set();
const answeredListeners = new Set<() => void>();

function setAnswered(next: ReadonlySet<string>): void {
  answeredKeys = next;
  for (const listener of answeredListeners) listener();
}

export const inboxAnswered = {
  add(...keys: string[]): void {
    setAnswered(new Set([...answeredKeys, ...keys]));
  },
  clear(): void {
    if (answeredKeys.size > 0) setAnswered(new Set());
  },
};

function useAnsweredKeys(): ReadonlySet<string> {
  return useSyncExternalStore(
    (listener) => {
      answeredListeners.add(listener);
      return () => answeredListeners.delete(listener);
    },
    () => answeredKeys,
    () => answeredKeys,
  );
}

/**
 * An on/off switch kept on this device, `fallback` until the reader flips it. One
 * value for the page, so every reader agrees the moment it flips, and every
 * other open tab of this browser follows through the `storage` event; a
 * browser that refuses storage keeps it in memory for the visit.
 */
function deviceSwitch(
  key: string,
  fallback = false,
): () => [on: boolean, setOn: (on: boolean) => void] {
  // Per account: a tab that switches reads the next account's switch, not this one's.
  const values = new Map<string | null, boolean>();
  const listeners = new Set<() => void>();
  const parse = (stored: string | null | undefined): boolean =>
    stored === 'true' || stored === 'false' ? stored === 'true' : fallback;
  const read = (): boolean => {
    const at = accountStorage.keyOf(key);
    let value = values.get(at);
    if (value === undefined) {
      value = parse(accountStorage.getItem(key));
      values.set(at, value);
    }
    return value;
  };
  const set = (on: boolean): void => {
    if (read() === on) return;
    values.set(accountStorage.keyOf(key), on);
    try {
      accountStorage.setItem(key, String(on));
    } catch {
      // Kept in memory above; storage refused it.
    }
    for (const listener of listeners) listener();
  };
  // Another tab wrote it: take its value, so turning it off anywhere stops it
  // everywhere. A write for an account this tab is not on now is taken too,
  // so coming back to that account shows it rather than what was held before.
  const fromAnotherTab = (event: StorageEvent) => {
    if (event.key === null || !event.key.endsWith(`:${key}`)) return;
    values.set(event.key, parse(event.newValue));
    if (event.key === accountStorage.keyOf(key)) {
      for (const listener of listeners) listener();
    }
  };
  const subscribe = (listener: () => void) => {
    if (listeners.size === 0) globalThis.addEventListener?.('storage', fromAnotherTab);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) globalThis.removeEventListener?.('storage', fromAnotherTab);
    };
  };
  return () => [useSyncExternalStore(subscribe, read, () => fallback), set];
}

/**
 * Whether the Inbox lists pull requests (a review asked of you, yours ready to
 * merge), kept on this device. Off unless the reader turns it on: the agents
 * open pull requests under the reader's account, so every one of them would
 * wait here as theirs to merge. Off, their two reads are not made at all.
 */
export const useInboxPullsShown = deviceSwitch('oppenheimer.inbox.pulls');

/**
 * Whether the Inbox lists a session left quiet past the deployment's
 * threshold, kept on this device. On until the
 * reader turns it off, from the sessions sidebar's menu.
 */
export const useUnattendedSessionsShown = deviceSwitch('oppenheimer.inbox.unattended', true);

/** The open reports, every page of them; `inboxReport.changed` refetches them. */
function useInboxReportsQuery() {
  const app = useConsumerApp();
  return { queryKey: inboxKeys.reports(), queryFn: () => app.inbox.findOpenReports() };
}

function useFailedRunsQuery() {
  const app = useConsumerApp();
  return {
    queryKey: automationsKeys.runWalk(FAILED_RUNS),
    queryFn: () => app.automations.findEveryRun(FAILED_RUNS),
  };
}

/**
 * The Inbox's sources, side by side: what needs you, and the projects every
 * item is filed under. Each keeps its own key, poll and stream coverage, so
 * a session, a run, an approval, a bot's notice or a report that changes
 * moves the Inbox with it.
 */
function useInboxSourceQueries() {
  return [
    { ...useSessionListQuery(), ...useSessionListPoll() },
    usePendingBotApprovalsQuery(),
    useFailedRunsQuery(),
    useBotNoticesQuery(),
    useInboxReportsQuery(),
    useProjectListQuery(),
    useTaskListQuery(),
  ] as const;
}

/** The pull request scopes the Inbox reads: none while they are hidden. */
function usePullQueries(shown: boolean) {
  const requested = usePullRequestQueueQuery('requested');
  const mine = usePullRequestQueueQuery('mine');
  return shown ? [requested, mine] : [];
}

type SourceQueries = ReturnType<typeof useInboxSourceQueries>;
type PullQueries = ReturnType<typeof usePullQueries>;
type Answer<I extends number> = Awaited<ReturnType<SourceQueries[I]['queryFn']>>;
type PullAnswer = Awaited<ReturnType<PullQueries[number]['queryFn']>>;

/** The sources' answers, in `useInboxSourceQueries`'s order. */
type SourceAnswers = [Answer<0>, Answer<1>, Answer<2>, Answer<3>, Answer<4>, Answer<5>, Answer<6>];

/** The reads' answers as the composition takes them. */
function sourcesOf(
  [sessions, approvals, runs, botNotices, reports, projects, tasks]: SourceAnswers,
  pulls: readonly (PullAnswer | undefined)[],
): InboxSources {
  // In `usePullQueries`'s order; the one place that order is read.
  const [requested, mine] = pulls;
  return {
    sessions,
    approvals,
    requested: requested?.items ?? [],
    mine: mine?.items ?? [],
    failedRuns: runs.items,
    botNotices,
    reports: reports.reports,
    tasks,
    projects,
  };
}

/**
 * The caller's marks on every item the sources hold, asked by key: one
 * lookup per read of the Inbox, at a key of its own, so it suspends once,
 * polls and refreshes with the sources, and is what every mark written moves
 * at once. It reads the sources through their own keys, joining a fetch
 * already under way, so it asks about what the Inbox is about to draw. A key
 * a source brings later is asked by `useMarkGap` until this reads again.
 */
function useInboxMarksQuery(sources: SourceQueries, pulls: PullQueries) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const read = <T>(query: { queryKey: QueryKey; queryFn: () => Promise<T> }) =>
    queryClient.ensureQueryData({ queryKey: query.queryKey, queryFn: query.queryFn });
  return {
    queryKey: inboxKeys.markLookup(),
    queryFn: async (): Promise<InboxMarkLookup> => {
      const [answers, pullAnswers] = await Promise.all([
        Promise.all([
          read(sources[0]),
          read(sources[1]),
          read(sources[2]),
          read(sources[3]),
          read(sources[4]),
          read(sources[5]),
          read(sources[6]),
        ]),
        Promise.all(pulls.map(read)),
      ]);
      const keys = inboxItemKeys(sourcesOf(answers, pullAnswers));
      return { keys, marks: await app.inbox.lookupMarks(keys) };
    },
  };
}

/**
 * The marks of the items the sources hold that the last lookup did not ask
 * about (a session that started waiting, an approval just raised), asked by
 * those keys. Until it answers, those items are held back; once the lookup
 * reads again and asks them itself, there is no gap and this reads nothing.
 * While the next gap loads, the last answer stays: the keys it asked are still
 * known, so an item already on screen does not drop out for a round trip.
 */
function useMarkGap(sources: InboxSources | null, lookup: InboxMarkLookup | undefined) {
  const app = useConsumerApp();
  const asked = new Set(lookup?.keys ?? []);
  const missing =
    sources && lookup
      ? [...new Set(inboxItemKeys(sources))].filter((key) => !asked.has(key)).sort()
      : [];
  return useQuery<InboxMarkLookup, Error>({
    queryKey: inboxKeys.markGap(missing),
    queryFn:
      missing.length > 0
        ? async () => ({ keys: missing, marks: await app.inbox.lookupMarks(missing) })
        : skipToken,
    placeholderData: keepPreviousData,
  });
}

/**
 * What the composition knows of the marks: the lookup's, and the gap's for
 * the keys the lookup did not ask, with every key either asked. A key both
 * asked takes the lookup's answer, which a write moves too.
 */
function knownMarks(
  lookup: InboxMarkLookup,
  gap: InboxMarkLookup | undefined,
): { marks: InboxMarkEntity[]; asked: ReadonlySet<string> } {
  const asked = new Set(lookup.keys);
  const fromGap = (gap?.marks ?? []).filter((mark) => !asked.has(mark.itemKey));
  for (const key of gap?.keys ?? []) asked.add(key);
  return { marks: [...lookup.marks, ...fromGap], asked };
}

/** The Inbox's reads: its sources, the pull requests while they are shown, and the marks. */
function useInboxQueries(pulls: boolean) {
  const sources = useInboxSourceQueries();
  const pullQueries = usePullQueries(pulls);
  return { sources, pullQueries, marks: useInboxMarksQuery(sources, pullQueries) };
}

/** Every read the Inbox polls and refreshes, as one list. */
function everyRead({ sources, pullQueries, marks }: ReturnType<typeof useInboxQueries>) {
  return [...sources, ...pullQueries, marks];
}

/**
 * The `inbox` poll over every read, as observers of their own: a read's
 * own poll keeps its pace and its hidden-tab bit, and this one pauses on a
 * hidden tab whatever those say. It draws nothing, so it never re-renders.
 */
function useInboxPoll(pulls: boolean) {
  useQueries({
    queries: everyRead(useInboxQueries(pulls)).map(({ queryKey, queryFn }) => ({
      queryKey,
      queryFn,
      ...pollWhile('inbox', true),
    })),
    combine: () => null,
  });
}

/** The walks that stopped short of their last page, as the first one's reason. */
function stoppedShort(runs: Answer<2>, reports: Answer<4>): Error | null {
  return runs.stoppedShort ?? reports.stoppedShort;
}

/**
 * The Inbox under a Suspense `QueryState`, after the caller's marks at `now`
 * (a snooze that has ended no longer hides its item): what needs you in
 * order, what you marked done that still does, what is snoozed, and the
 * projects the items are filed under (the Project facet's names). `error`
 * is the first refetch that failed over data already drawn, or a walk over
 * pages (the open reports, the failed runs) that stopped short and kept what
 * it read.
 *
 * `now` comes from the caller's clock (`useNow`), never read here, so a
 * snooze comes back on the caller's tick. Every read polls as `inbox` while
 * it is mounted (`useInboxPoll`).
 */
export function useSuspenseInbox(
  now: number,
): InboxView & { projects: ProjectEntity[]; answered: ReadonlySet<string>; error: Error | null } {
  const [pullsShown] = useInboxPullsShown();
  useInboxPoll(pullsShown);
  const reads = useInboxQueries(pullsShown);
  // The lookup joins the sources' fetches, so they are under way together.
  const [sessions, approvals, runs, botNotices, reports, projects, tasks, marks] =
    useSuspenseQueries({ queries: [...reads.sources, reads.marks] });
  const pullResults = useSuspenseQueries({ queries: reads.pullQueries });
  const [requested, mine] = pullResults.map((result) => result.data);
  const answered = useAnsweredKeys();
  const [unattended] = useUnattendedSessionsShown();
  const sources = useMemo(
    () =>
      sourcesOf(
        [
          sessions.data,
          approvals.data,
          runs.data,
          botNotices.data,
          reports.data,
          projects.data,
          tasks.data,
        ],
        [requested, mine],
      ),
    [
      sessions.data,
      approvals.data,
      runs.data,
      botNotices.data,
      reports.data,
      projects.data,
      tasks.data,
      requested,
      mine,
    ],
  );
  const gap = useMarkGap(sources, marks.data);
  const view = useMemo(() => {
    const known = knownMarks(marks.data, gap.data);
    return composeInbox(sources, known.marks, now, answered, { unattended, asked: known.asked });
  }, [sources, marks.data, gap.data, now, answered, unattended]);
  const error =
    sessions.error ??
    approvals.error ??
    pullResults.find((result) => result.error)?.error ??
    runs.error ??
    botNotices.error ??
    reports.error ??
    projects.error ??
    tasks.error ??
    marks.error ??
    gap.error ??
    stoppedShort(runs.data, reports.data);
  return { ...view, projects: projects.data, answered, error };
}

/**
 * How many things need you, for the rail; `undefined` until every read has
 * answered, so no count is drawn before it is known.
 */
export function useInboxCount(now: number): number | undefined {
  const [pullsShown] = useInboxPullsShown();
  const reads = useInboxQueries(pullsShown);
  const results = useQueries({ queries: [...reads.sources, reads.marks] });
  const marks = results[results.length - 1];
  const pullResults = useQueries({ queries: reads.pullQueries });
  const answered = useAnsweredKeys();
  const [unattended] = useUnattendedSessionsShown();
  const answers = results.slice(0, -1).map((result) => result.data);
  const sources =
    answers.every((data) => data !== undefined) && pullResults.every((result) => result.data)
      ? sourcesOf(
          answers as SourceAnswers,
          pullResults.map((result) => result.data as PullAnswer),
        )
      : null;
  const lookup = marks?.data as InboxMarkLookup | undefined;
  const gap = useMarkGap(sources, lookup);
  if (!sources || !lookup) return undefined;
  const known = knownMarks(lookup, gap.data);
  return composeInbox(sources, known.marks, now, answered, { unattended, asked: known.asked }).open
    .length;
}

/**
 * Reads the Inbox again now, every source at once, for its Refresh button;
 * `refreshing` holds while any of them is still answering. A read that fails
 * shows as the Inbox's `error`, as a poll's would.
 */
export function useRefreshInbox(): { refresh: () => void; refreshing: boolean } {
  const queryClient = useQueryClient();
  const [pullsShown] = useInboxPullsShown();
  const keys = everyRead(useInboxQueries(pullsShown)).map((query) => query.queryKey);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    void Promise.all(
      keys.map((queryKey) => queryClient.refetchQueries({ queryKey, exact: true })),
    ).finally(() => setRefreshing(false));
  };
  return { refresh, refreshing };
}

export interface PutInboxMarkVariables {
  itemKey: string;
  mark: InboxMark;
  /** With a snooze, and only with one. */
  until?: Date;
}

interface MarksContext {
  previous?: [QueryKey, InboxMarkLookup | undefined][];
}

/**
 * The marks with `keys` taking `next`: every row on those keys goes, and
 * `next` comes in their place (none, to clear them), and the keys count as
 * asked. Rows on other keys, a write still in flight among them, are left as
 * they are. Both the click and the server's answer go through it, for one
 * occurrence or a selection, on every lookup held.
 */
function replaceMarks(
  lookup: InboxMarkLookup | undefined,
  keys: Iterable<string>,
  next: readonly InboxMarkEntity[],
): InboxMarkLookup | undefined {
  if (!lookup) return lookup;
  const replaced = new Set(keys);
  return {
    keys: [...new Set([...lookup.keys, ...replaced])],
    marks: [...lookup.marks.filter((mark) => !replaced.has(mark.itemKey)), ...next],
  };
}

/** Writes `next` on `keys` into every lookup held. */
function setMarks(
  queryClient: ReturnType<typeof useQueryClient>,
  keys: Iterable<string>,
  next: readonly InboxMarkEntity[],
): void {
  const written = [...keys];
  queryClient.setQueriesData<InboxMarkLookup>({ queryKey: inboxKeys.marks() }, (lookup) =>
    replaceMarks(lookup, written, next),
  );
}

/**
 * Writes the marks at once, so the row moves on the click, and returns what
 * every lookup held so a refusal can put them back.
 */
async function writeMarks(
  queryClient: ReturnType<typeof useQueryClient>,
  keys: Iterable<string>,
  next: readonly InboxMarkEntity[],
): Promise<MarksContext> {
  // Only the lookup: a key written counts as the lookup's, so a gap answering
  // late cannot put an old mark back, and cancelling its first fetch would
  // hold its items back until the next lookup.
  const cancelled = queryClient.cancelQueries({ queryKey: inboxKeys.markLookup() });
  const previous = queryClient.getQueriesData<InboxMarkLookup>({ queryKey: inboxKeys.marks() });
  setMarks(queryClient, keys, next);
  await cancelled;
  return { previous };
}

function restoreMarks(queryClient: ReturnType<typeof useQueryClient>, context?: MarksContext) {
  for (const [queryKey, lookup] of context?.previous ?? []) {
    queryClient.setQueryData(queryKey, lookup);
  }
  void queryClient.invalidateQueries({ queryKey: inboxKeys.marks() });
}

/**
 * Marks one occurrence done, low, snoozed or deleted. The list moves on
 * the click; the server's mark replaces the provisional one, and a refusal
 * puts the list back.
 */
export function usePutInboxMark(
  options?: UseMutationOptions<InboxMarkEntity, Error, PutInboxMarkVariables, MarksContext>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useMutation({
    ...withCacheOnSuccess(options, (saved) => {
      setMarks(queryClient, [saved.itemKey], [saved]);
    }),
    mutationFn: ({ itemKey, mark, until }: PutInboxMarkVariables) =>
      app.inbox.putMark(itemKey, mark, until),
    onMutate: ({ itemKey, mark, until }) =>
      writeMarks(
        queryClient,
        [itemKey],
        [new InboxMarkEntity(itemKey, mark, until ?? null, new Date())],
      ),
    onError: (error, variables, context, mutation) => {
      restoreMarks(queryClient, context);
      return options?.onError?.(error, variables, context, mutation);
    },
  });
}

/** Clears an occurrence's mark: Bring back, Restore priority. Moves on the click, as a put does. */
export function useDeleteInboxMark(
  options?: UseMutationOptions<void, Error, string, MarksContext>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useMutation({
    ...withCacheOnSuccess(options, () =>
      queryClient.invalidateQueries({ queryKey: inboxKeys.marks() }),
    ),
    mutationFn: (itemKey: string) => app.inbox.deleteMark(itemKey),
    onMutate: (itemKey) => writeMarks(queryClient, [itemKey], []),
    onError: (error, itemKey, context, mutation) => {
      restoreMarks(queryClient, context);
      return options?.onError?.(error, itemKey, context, mutation);
    },
  });
}

export interface PutInboxMarksVariables {
  itemKeys: readonly string[];
  /** `null` clears each one's mark (Restore priority on a selection). */
  mark: InboxMark | null;
  /** With a snooze, and only with one. */
  until?: Date;
}

/**
 * Marks a selection at once (`POST /inbox/marks/batch`): one write to the
 * cached list, so every row moves on the click, then one request for all of
 * them. The API checks every key and writes them in one transaction, so a
 * refusal puts the list back as it was.
 */
export function usePutInboxMarks(
  options?: UseMutationOptions<InboxMarkEntity[], Error, PutInboxMarksVariables, MarksContext>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useMutation({
    // Only the selection's rows take the server's answer: another mark still
    // in flight keeps its provisional row.
    ...withCacheOnSuccess(options, (saved, { itemKeys }) => {
      const keys = new Set(itemKeys);
      setMarks(
        queryClient,
        keys,
        saved.filter((mark) => keys.has(mark.itemKey)),
      );
    }),
    mutationFn: ({ itemKeys, mark, until }: PutInboxMarksVariables) =>
      app.inbox.putMarks(itemKeys, mark, until),
    onMutate: ({ itemKeys, mark, until }) =>
      writeMarks(
        queryClient,
        itemKeys,
        mark === null
          ? []
          : itemKeys.map(
              (itemKey) => new InboxMarkEntity(itemKey, mark, until ?? null, new Date()),
            ),
      ),
    onError: (error, variables, context, mutation) => {
      restoreMarks(queryClient, context);
      return options?.onError?.(error, variables, context, mutation);
    },
  });
}

/** A report's pictures, as `useInboxReportImages` reads them: each one's bytes once they are in. */
export interface InboxReportImageReads {
  blobs: readonly (Blob | undefined)[];
  /** Which could not be read, by position. */
  failed: readonly boolean[];
}

/** Module-level, so TanStack keeps the combined value while no read changes. */
function combineImages(
  results: { data: Blob | undefined; isError: boolean }[],
): InboxReportImageReads {
  return {
    blobs: results.map((result) => result.data),
    failed: results.map((result) => result.isError),
  };
}

/**
 * The pictures one report carries, each its bytes as a `Blob`, in order, for
 * its card to draw and open. They never change under an id, so they are read
 * once; like everything under `inbox`, they are never written to the
 * persisted cache.
 */
export function useInboxReportImages(reportId: string, imageIds: readonly string[]) {
  const app = useConsumerApp();
  return useQueries({
    queries: imageIds.map((imageId) => ({
      queryKey: inboxKeys.reportImage(reportId, imageId),
      queryFn: () => app.inbox.readReportImage(reportId, imageId),
      staleTime: Number.POSITIVE_INFINITY,
      structuralSharing: false,
    })),
    combine: combineImages,
  });
}

export interface AnswerInboxReportVariables {
  id: string;
  text: string;
}

/**
 * Answers a report from its card. The answered report replaces its row, so
 * it leaves the Inbox without waiting for the stream to say so. A refusal
 * reads the reports again: the one refusal a reader meets is a report
 * answered somewhere else first (`INBOX_006`), which is no longer theirs to
 * answer.
 */
export function useAnswerInboxReport(
  options?: UseMutationOptions<InboxReportEntity, Error, AnswerInboxReportVariables>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useMutation({
    ...withCacheOnSuccess(options, (answered) => {
      queryClient.setQueryData<InboxReportWalk>(inboxKeys.reports(), (walk) =>
        walk
          ? {
              ...walk,
              reports: walk.reports.map((report) =>
                report.id === answered.id ? answered : report,
              ),
            }
          : walk,
      );
    }),
    mutationFn: ({ id, text }: AnswerInboxReportVariables) => app.inbox.answerReport(id, text),
    onError: (error, variables, context, mutation) => {
      void queryClient.invalidateQueries({ queryKey: inboxKeys.reports() });
      return options?.onError?.(error, variables, context, mutation);
    },
  });
}
