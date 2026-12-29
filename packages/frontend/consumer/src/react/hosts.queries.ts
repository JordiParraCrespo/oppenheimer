'use client';

import { useQuery, useSuspenseQuery, withCacheOnSuccess } from '@oppenheimer/frontend-core/react';
import type {
  HostPreferencesChangeDto,
  HostPreferencesDto,
} from '@oppenheimer/shared/schemas/host';
import {
  skipToken,
  type UseMutationOptions,
  type UseQueryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  HostEntity,
  HostFinding,
  HostFolderSearch,
  HostFolders,
  HostPairing,
  HostPairingToken,
} from '../modules/hosts/host.entity';
import { useConsumerApp } from './context';
import { hostsKeys } from './hosts.keys';
import { type Poll, type PollKeys, usePollWhile } from './live-poll';
import { mutation } from './mutation';

/**
 * The hosts the caller has paired: New session's host chip and the pairing surfaces.
 *
 * Pass `select` to subscribe to less than the whole list — one host's name, the
 * ids — so a refetch that changes nothing the reader shows does not re-render
 * it. A component that only needs the list inside an event handler should not
 * subscribe at all: that is `useHostsSnapshot`.
 */
export function useHosts<TData = HostEntity[]>(options?: HostListOptions<TData>) {
  return useHostList(options);
}

/**
 * {@link useHosts} for a component under a Suspense `QueryState`: no poll, and
 * `select` reads less than the whole list, as there.
 */
export function useSuspenseHosts<TData = HostEntity[]>(select?: (hosts: HostEntity[]) => TData) {
  return useSuspenseQuery<HostEntity[], Error, TData>({
    ...useHostListQuery(),
    ...(select ? { select } : {}),
  });
}

/**
 * The hosts, for a view that shows whether each is online. Presence is not
 * streamed to the console yet, so the list polls on `LIVE_POLL.hostPresence`
 * while `watching` holds: for as long as Settings → Hosts is mounted, and for
 * as long as a session's terminal is told its host is offline. `select` reads
 * less than the whole list, as on `useHosts`.
 */
export function useHostPresence<TData = HostEntity[]>({
  enabled = true,
  watching = true,
  select,
}: {
  /** `false` reads nothing at all: a caller with no host to watch. */
  enabled?: boolean;
  watching?: boolean;
  select?: (hosts: HostEntity[]) => TData;
} = {}) {
  const poll = useHostPresencePoll(enabled && watching);
  return useHostList<TData>({ enabled, ...(select ? { select } : {}) }, poll);
}

/**
 * {@link useHostPresence} for a component under `<Suspense>`: the same list, the
 * same poll, but it suspends until the first answer and throws a first
 * failure to the nearest error boundary, so `data` is always the hosts. A poll
 * that fails over hosts already drawn does not throw; it is `error` on the
 * result.
 */
export function useSuspenseHostPresence() {
  const list = useHostListQuery();
  const poll = useHostPresencePoll(true);
  return useSuspenseQuery<HostEntity[], Error>({ ...list, ...poll });
}

/**
 * What `GET /v1/hosts` is, for every read of it: the key and the fetch, once.
 * {@link useHostList} and the Suspense reads all spread it, so they cannot
 * drift from one another. Not in the barrel: the combined Suspense reads in
 * other files spread it too.
 */
export function useHostListQuery() {
  const app = useConsumerApp();
  return { queryKey: hostsKeys.list(), queryFn: () => app.hosts.findAll() };
}

/** The presence poll over the hosts list, while `active` holds. */
export function useHostPresencePoll(active: boolean) {
  return usePollWhile<HostEntity[]>('hostPresence', hostsKeys.list(), active);
}

type HostListOptions<TData> = Omit<
  UseQueryOptions<HostEntity[], Error, TData>,
  'queryKey' | 'queryFn' | PollKeys
>;

/**
 * The one read of `GET /v1/hosts`, polling as `poll` says. Not in the barrel:
 * an app reads `useHosts`, which never polls, or `useHostPresence`, and the
 * pairing flow polls it on `LIVE_POLL.pairing`.
 */
export function useHostList<TData = HostEntity[]>(
  options?: HostListOptions<TData>,
  poll?: Poll<HostEntity[]>,
) {
  const list = useHostListQuery();
  return useQuery<HostEntity[], Error, TData>({ ...list, ...options, ...poll });
}

/**
 * The hosts as the cache holds them right now, without subscribing to them.
 *
 * For a read that happens in an event handler — a project pick that checks its
 * default host is still paired — where `useHosts` would re-render the
 * component on every refetch for a value it never draws. `undefined` until
 * something on screen has read the list.
 */
export function useHostsSnapshot(): () => HostEntity[] | undefined {
  const queryClient = useQueryClient();
  return () => queryClient.getQueryData<HostEntity[]>(hostsKeys.list());
}

/**
 * One directory of a host, as its runner lists it now: New session's folder
 * picker. `path` is absolute, or null for the home directory, whose answer
 * carries `home` — so the picker can turn `~` into a path.
 *
 * The API caches nothing and neither does this beyond the visit: a folder
 * made a minute ago must show. A refusal is the answer (no such folder, the
 * host is away, the runner cannot list), so it is not retried. Mount the
 * reader only while there is a host to ask: the picker's open popup.
 */
export function useHostFolders<TData = HostFolders>(
  hostId: string,
  path: string | null,
  options?: Omit<UseQueryOptions<HostFolders, Error, TData>, 'queryKey' | 'queryFn'>,
) {
  const app = useConsumerApp();

  return useQuery<HostFolders, Error, TData>({
    queryKey: hostsKeys.folders(hostId, path),
    queryFn: () => app.hosts.findFolders(hostId, path ?? undefined),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    ...options,
  });
}

/**
 * The folders under a host's home whose name holds `text`, found by its
 * runner now: New session's folder picker, while a name with no `/` is typed.
 * Null asks nothing. Like a listing, a refusal is the answer and is not
 * retried, and what was found a minute ago is not trusted.
 */
export function useHostFolderSearch<TData = HostFolderSearch>(
  hostId: string,
  text: string | null,
  options?: Omit<UseQueryOptions<HostFolderSearch, Error, TData>, 'queryKey' | 'queryFn'>,
) {
  const app = useConsumerApp();

  return useQuery<HostFolderSearch, Error, TData>({
    queryKey: hostsKeys.folderSearch(hostId, text),
    queryFn: text !== null ? () => app.hosts.searchFolders(hostId, text) : skipToken,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    ...options,
  });
}

/**
 * The token Add host is showing.
 *
 * A query, though minting writes: the step needs exactly one token while it is
 * open, fetched once on mount and replaced by `useReplacePairing` on request.
 * Minting from an effect would need a ref to survive StrictMode and would
 * leave the old command on screen until the next one resolved.
 *
 * Never cached beyond the visit: a token is single-use and hour-long, so a
 * second visit must not show a secret that no longer pairs anything.
 */
export function useCurrentPairing(
  name: string,
  options?: Omit<UseQueryOptions<HostPairing, Error>, 'queryKey' | 'queryFn'>,
) {
  const app = useConsumerApp();

  return useQuery({
    queryKey: hostsKeys.pairingDetail(name),
    queryFn: () => app.hosts.pair(name),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
    ...options,
  });
}

/**
 * Add host's "New token": mint a replacement for the token on screen and put
 * it where `useCurrentPairing(name)` reads it. A refused mint (the cap, a
 * network error) leaves the one on screen spendable and unchanged.
 */
export function useReplacePairing(name: string) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (replaces: string | undefined) => app.hosts.pair(name, replaces),
    onSuccess: (pairing) => {
      queryClient.setQueryData(hostsKeys.pairingDetail(name), pairing);
    },
  });
}

/**
 * The caller's pairing tokens. Add host polls this to find out whether the
 * token it minted has been spent, and on which machine.
 */
export function usePairingTokens(
  options?: Omit<UseQueryOptions<HostPairingToken[], Error>, 'queryKey' | 'queryFn' | PollKeys>,
  poll?: Poll<HostPairingToken[]>,
) {
  const app = useConsumerApp();

  return useQuery({
    queryKey: hostsKeys.pairingList(),
    queryFn: () => app.hosts.pairings(),
    ...options,
    ...poll,
  });
}

export const useRemoveHost = mutation<void, { id: string; wipe?: boolean }>({
  run: (app, { id, wipe }) => app.hosts.remove(id, wipe),
  invalidates: () => [hostsKeys.lists()],
});

/**
 * Nothing to refresh on success: the version on the row changes only once the
 * runner has restarted and said hello, which the list's own polling picks up.
 */
export const useUpdateHostRunner = mutation<void, string>({
  run: (app, id) => app.hosts.updateRunner(id),
});

/**
 * The list is refreshed rather than patched: the row's status and counts come
 * back from the same read, so one source says what a host is.
 */
export const useRenameHost = mutation<HostEntity, { id: string; name: string }>({
  run: (app, { id, name }) => app.hosts.rename(id, name),
  invalidates: () => [hostsKeys.lists()],
});

/**
 * A host's settings, asked of its runner (Settings → Hosts, a host's
 * Settings), under a Suspense `QueryState`. Asked again each time the dialog
 * opens and dropped once it closes: what is on the host can change from
 * another console or a restart, and a cached "restarting" would outlive the
 * restart. Never retried on its own: a host that is offline or too old says
 * so at once, and Try again asks again.
 */
export function useSuspenseHostPreferences(id: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<HostPreferencesDto, Error>({
    queryKey: hostsKeys.preferences(id),
    queryFn: () => app.hosts.preferences(id),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

/**
 * What a host's runner finds on it, asked of it live: `null` from a runner too
 * old to be asked. Mount the reader only while the host is
 * online. Kept a minute, since a check
 * runs programs on the host, and never retried on its own: a runner that did
 * not answer in time is not helped by a second question.
 */
export function useHostDiagnosis(id: string) {
  const app = useConsumerApp();
  return useQuery<HostFinding[] | null, Error>({
    queryKey: hostsKeys.diagnosis(id),
    queryFn: () => app.hosts.diagnosis(id),
    staleTime: 60_000,
    // A host that came back, or was updated, is mounted again: what it said
    // before is shown and asked anew.
    refetchOnMount: 'always',
    retry: false,
  });
}

/**
 * Changes a host's settings. The answer is the runner's own, what it saved,
 * so it replaces the cached read rather than asking again while the runner
 * restarts to apply it. A read already in flight (a refetch on focus) is
 * cancelled first, so it cannot land after the save and put the old values
 * back on screen.
 */
export function useUpdateHostPreferences(
  options?: Omit<
    UseMutationOptions<HostPreferencesDto, Error, { id: string; change: HostPreferencesChangeDto }>,
    'mutationFn' | 'onMutate'
  >,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, change }: { id: string; change: HostPreferencesChangeDto }) =>
      app.hosts.updatePreferences(id, change),
    onMutate: async ({ id }) => {
      await queryClient.cancelQueries({ queryKey: hostsKeys.preferences(id) });
    },
    ...withCacheOnSuccess(options, (saved, { id }) => {
      queryClient.setQueryData<HostPreferencesDto>(hostsKeys.preferences(id), saved);
    }),
  });
}
