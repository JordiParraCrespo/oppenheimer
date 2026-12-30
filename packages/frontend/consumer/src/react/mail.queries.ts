'use client';

import {
  useQuery,
  useSuspenseInfiniteQuery,
  useSuspenseQuery,
} from '@oppenheimer/frontend-core/react';
import type { InfiniteData } from '@tanstack/react-query';
import type { GmailConnectionEntity, ScheduledMailPage } from '../modules/mail';
import { useConsumerApp } from './context';
import { usePollWhile } from './live-poll';
import { mailKeys } from './mail.keys';
import { mutation } from './mutation';

/** The reader's own Gmail accounts, as every screen that lists them reads them. */
export function useGmailConnectionsQuery() {
  const app = useConsumerApp();
  return { queryKey: mailKeys.connections(), queryFn: () => app.mail.findConnections() };
}

/** The reader's own Gmail accounts, oldest first, under a Suspense `QueryState`: Settings → Mail. */
export function useSuspenseGmailConnections() {
  return useSuspenseQuery<GmailConnectionEntity[], Error>(useGmailConnectionsQuery());
}

/**
 * The same accounts without suspending, for a screen that only reads their
 * health beside something else (a routine's card): fetched only while
 * `enabled`, and read again every minute while it is, so a disconnect or a
 * recovery reaches a card left open. An error there is that screen's to show,
 * not a blank page.
 */
export function useGmailConnections({ enabled }: { enabled: boolean }) {
  const query = useGmailConnectionsQuery();
  return useQuery<GmailConnectionEntity[], Error>({
    ...query,
    enabled,
    ...usePollWhile('gmailWatch', query.queryKey, enabled),
  });
}

/**
 * Asks for Google's consent page and sends the browser there: a new account,
 * or, given a connection's id, a reconnect of that one.
 */
export const useStartGmailConnection = mutation<string, string | undefined>({
  run: (app, connectionId) => app.mail.startConnection(connectionId),
  update: (_queryClient, url) => {
    window.location.assign(url);
  },
});

/** Hands Google's redirect to the API: the account it names is added, or reconnected in place. */
export const useConnectGmail = mutation<GmailConnectionEntity, { code: string; state: string }>({
  run: (app, { code, state }) => app.mail.connect(code, state),
  update: (queryClient) => queryClient.invalidateQueries({ queryKey: mailKeys.connections() }),
});

/** Renames one account; the row the server answered is written in place. */
export const useRenameGmailConnection = mutation<
  GmailConnectionEntity,
  { id: string; label: string }
>({
  run: (app, { id, label }) => app.mail.rename(id, label),
  update: (queryClient, renamed) => {
    queryClient.setQueryData<GmailConnectionEntity[]>(mailKeys.connections(), (rows) =>
      rows?.map((row) => (row.id === renamed.id ? renamed : row)),
    );
  },
});

/** Disconnects one account: its grant is revoked at Google and no bot reaches it again. */
export const useDisconnectGmail = mutation<void, string>({
  run: (app, id) => app.mail.disconnect(id),
  update: (queryClient) => queryClient.invalidateQueries({ queryKey: mailKeys.connections() }),
});

/**
 * The mail the reader's bots scheduled, still waiting, soonest first, under a
 * Suspense `QueryState`: the first page, then each later one `loadMore`
 * reads. A page that fails keeps the rows already read and is `moreError`;
 * `error` is a refetch that failed over rows already drawn.
 */
export function useSuspenseScheduledMail() {
  const app = useConsumerApp();
  const query = useSuspenseInfiniteQuery<
    ScheduledMailPage,
    Error,
    ReturnType<typeof mailKeys.scheduled>,
    string | null
  >({
    queryKey: mailKeys.scheduled(),
    queryFn: ({ pageParam }) => app.mail.findScheduled(pageParam ?? undefined),
    initialPageParam: null,
    getNextPageParam: (page) => page.nextCursor,
  });
  return {
    sends: query.data.pages.flatMap((page) => page.sends),
    hasMore: query.hasNextPage,
    loadMore: () => {
      if (!query.isFetchingNextPage) void query.fetchNextPage();
    },
    loadingMore: query.isFetchingNextPage,
    moreError: query.isFetchNextPageError ? query.error : null,
    error: query.isRefetchError ? query.error : null,
  };
}

/** Cancels one scheduled send; it leaves whichever page held it, and the list is read again. */
export const useCancelScheduledMail = mutation<void, string>({
  run: (app, id) => app.mail.cancelScheduled(id),
  update: (queryClient, _result, id) => {
    queryClient.setQueryData<InfiniteData<ScheduledMailPage, string | null>>(
      mailKeys.scheduled(),
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            sends: page.sends.filter((send) => send.id !== id),
          })),
        },
    );
    return queryClient.invalidateQueries({ queryKey: mailKeys.scheduled() });
  },
});
