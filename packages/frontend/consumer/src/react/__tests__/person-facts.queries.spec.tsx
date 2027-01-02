/**
 * Settings → Memory's facts read a page at a time (`useSuspensePersonFacts`):
 * the first page asks for no cursor, Load older facts reads the page after
 * the cursor under the rows already there, a page that fails keeps them, and
 * the heading's count is the API's total, not the rows read. A fact
 * forgotten from a later page there is known to be shared, so every bot's
 * memory and the list itself are read again.
 */
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { BotMemoryFactEntity, type PersonFactPage } from '../../modules/bots/bot.entity';
import { botsKeys } from '../bots.keys';
import { useClearBotMemory, useDeleteBotFact, useSuspensePersonFacts } from '../bots.queries';
import { fakeKernel } from './fake-kernel';

const at = new Date('2026-10-01T00:00:00Z');

function fact(id: string, botId = 'bot-1'): BotMemoryFactEntity {
  return new BotMemoryFactEntity(id, id, 'bot', 'profile', 'person', botId, at, at);
}

type FindPersonFacts = (cursor?: string) => Promise<PersonFactPage>;

function setup(findPersonFacts: FindPersonFacts) {
  const removeFact = vi.fn(async () => {});
  const app = fakeKernel({
    [TOKENS.BotsRepository]: {
      findPersonFacts: vi.fn(findPersonFacts),
      removeFact,
      clearMemory: vi.fn(async () => {}),
    },
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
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
    () => ({
      list: useSuspensePersonFacts(),
      remove: useDeleteBotFact(),
      clear: useClearBotMemory(),
    }),
    { wrapper },
  );
  return { ...view, queryClient };
}

const ids = (rows: readonly BotMemoryFactEntity[]) => rows.map((row) => row.id);

describe('useSuspensePersonFacts', () => {
  // What breaks this: the facts read as one unbounded list, Load older asking
  // again without the cursor, or the heading counting the rows read.
  it('reads the older page after the cursor under the rows already there, keeps them when it fails, and counts them all', async () => {
    let failNext = true;
    const findPersonFacts = vi.fn<FindPersonFacts>(async (cursor) => {
      if (!cursor) return { facts: [fact('f3'), fact('f2')], nextCursor: 'below-2', total: 3 };
      if (failNext) throw new Error('down');
      return { facts: [fact('f1', 'bot-2')], nextCursor: null, total: 3 };
    });
    const { result } = setup(findPersonFacts);
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(ids(result.current.list.facts)).toEqual(['f3', 'f2']);
    expect(result.current.list.total).toBe(3);
    expect(findPersonFacts).toHaveBeenLastCalledWith(undefined);

    act(() => result.current.list.loadMore());
    await waitFor(() => expect(result.current.list.moreError).not.toBeNull());
    expect(ids(result.current.list.facts)).toEqual(['f3', 'f2']);
    expect(result.current.list.error).toBeNull();

    failNext = false;
    act(() => result.current.list.loadMore());
    await waitFor(() => expect(ids(result.current.list.facts)).toEqual(['f3', 'f2', 'f1']));
    expect(findPersonFacts).toHaveBeenLastCalledWith('below-2');
    expect(result.current.list.hasMore).toBe(false);
  });

  // What breaks this: whether a forgotten fact is shared read off the old
  // flat cache, so one forgotten from Settings → Memory's second page, whose
  // bot's own list was never read, refreshes neither the siblings nor the list.
  it('refreshes every bot’s memory and the list when a fact on a later page is forgotten there', async () => {
    const findPersonFacts = vi.fn<FindPersonFacts>(async (cursor) =>
      !cursor
        ? { facts: [fact('f2')], nextCursor: 'below-2', total: 2 }
        : { facts: [fact('f1', 'bot-2')], nextCursor: null, total: 2 },
    );
    const { result, queryClient } = setup(findPersonFacts);
    await waitFor(() => expect(result.current).not.toBeNull());
    act(() => result.current.list.loadMore());
    await waitFor(() => expect(ids(result.current.list.facts)).toEqual(['f2', 'f1']));
    queryClient.setQueryData(botsKeys.memoryList('bot-3'), [fact('f1', 'bot-2')]);
    const reads = findPersonFacts.mock.calls.length;

    await act(() => result.current.remove.mutateAsync({ id: 'bot-2', factId: 'f1' }));

    expect(queryClient.getQueryState(botsKeys.memoryList('bot-3'))?.isInvalidated).toBe(true);
    await waitFor(() => expect(findPersonFacts.mock.calls.length).toBeGreaterThan(reads));
  });

  // What breaks this: a cleared bot whose list is emptied whole, so what
  // another bot shares with it is missing until the list is read again.
  it('keeps what another bot shares when a bot forgets everything', async () => {
    const { result, queryClient } = setup(async () => ({ facts: [], nextCursor: null, total: 0 }));
    await waitFor(() => expect(result.current).not.toBeNull());
    queryClient.setQueryData(botsKeys.memoryList('bot-1'), [fact('own'), fact('theirs', 'bot-2')]);
    await act(() => result.current.clear.mutateAsync('bot-1'));
    expect(
      ids(queryClient.getQueryData<BotMemoryFactEntity[]>(botsKeys.memoryList('bot-1')) ?? []),
    ).toEqual(['theirs']);
  });
});
