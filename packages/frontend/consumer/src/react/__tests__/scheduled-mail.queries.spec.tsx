/**
 * Settings → Mail's scheduled mail read a page at a time
 * (`useSuspenseScheduledMail`): the first page asks for no cursor, Load
 * later sends reads the page after the cursor under the rows already there,
 * and a page that fails keeps them and says so apart from a refetch that
 * failed. A cancel takes its send off whichever page held it and reads the
 * list again.
 */
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { ScheduledMailEntity, type ScheduledMailPage } from '../../modules/mail';
import { mailKeys } from '../mail.keys';
import { useCancelScheduledMail, useSuspenseScheduledMail } from '../mail.queries';
import { fakeKernel } from './fake-kernel';

function send(id: string): ScheduledMailEntity {
  return new ScheduledMailEntity(id, 'ana@gmail.test', ['bo@client.test'], id, new Date(), null);
}

type FindScheduled = (cursor?: string) => Promise<ScheduledMailPage>;

function setup(findScheduled: FindScheduled, cancelScheduled = vi.fn(async (_id: string) => {})) {
  const app = fakeKernel({
    [TOKENS.MailRepository]: { findScheduled: vi.fn(findScheduled), cancelScheduled },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>
          <Suspense>{children}</Suspense>
        </OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  const view = renderHook(
    () => ({ list: useSuspenseScheduledMail(), cancel: useCancelScheduledMail() }),
    { wrapper },
  );
  return { ...view, queryClient };
}

const ids = (rows: readonly ScheduledMailEntity[]) => rows.map((row) => row.id);

describe('useSuspenseScheduledMail', () => {
  // What breaks this: the list read as one capped page with nothing to reach
  // the rest, or Load later asking again without the cursor (the soonest page twice).
  it('reads the later page after the cursor under the rows already there, and keeps them when it fails', async () => {
    let failNext = true;
    const findScheduled = vi.fn<FindScheduled>(async (cursor) => {
      if (!cursor) return { sends: [send('s1'), send('s2')], nextCursor: 'after-2' };
      if (failNext) throw new Error('down');
      return { sends: [send('s3')], nextCursor: null };
    });
    const { result } = setup(findScheduled);
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(ids(result.current.list.sends)).toEqual(['s1', 's2']);
    expect(findScheduled).toHaveBeenLastCalledWith(undefined);
    expect(result.current.list.hasMore).toBe(true);

    act(() => result.current.list.loadMore());
    await waitFor(() => expect(result.current.list.moreError).not.toBeNull());
    expect(ids(result.current.list.sends)).toEqual(['s1', 's2']);
    expect(result.current.list.error).toBeNull();

    failNext = false;
    act(() => result.current.list.loadMore());
    await waitFor(() => expect(ids(result.current.list.sends)).toEqual(['s1', 's2', 's3']));
    expect(findScheduled).toHaveBeenLastCalledWith('after-2');
    expect(result.current.list.moreError).toBeNull();
    expect(result.current.list.hasMore).toBe(false);
  });

  // What breaks this: a cancel that writes the list's old flat shape over the
  // pages, or filters only the first page, so a cancelled send on a later
  // page stays drawn with Cancel until the refetch lands, or the list is
  // never read again.
  it('takes a cancelled send off the later page that held it, and reads the list again', async () => {
    const cancelled = new Set<string>();
    const findScheduled = vi.fn<FindScheduled>(async (cursor) =>
      !cursor
        ? { sends: [send('s1')], nextCursor: 'after-1' }
        : {
            sends: [send('s2'), send('s3')].filter((row) => !cancelled.has(row.id)),
            nextCursor: null,
          },
    );
    const cancelScheduled = vi.fn(async (id: string) => {
      cancelled.add(id);
    });
    const { result, queryClient } = setup(findScheduled, cancelScheduled);
    await waitFor(() => expect(result.current).not.toBeNull());
    act(() => result.current.list.loadMore());
    await waitFor(() => expect(ids(result.current.list.sends)).toEqual(['s1', 's2', 's3']));
    const reads = findScheduled.mock.calls.length;

    await act(() => result.current.cancel.mutateAsync('s2'));

    expect(cancelScheduled).toHaveBeenCalledWith('s2');
    await waitFor(() => expect(ids(result.current.list.sends)).toEqual(['s1', 's3']));
    await waitFor(() => expect(findScheduled.mock.calls.length).toBeGreaterThan(reads));
    expect(queryClient.getQueryState(mailKeys.scheduled())?.status).toBe('success');
  });
});
