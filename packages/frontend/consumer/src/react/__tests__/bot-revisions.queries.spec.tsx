/**
 * A document's history read a page at a time (`useSuspenseBotRevisions`):
 * the first page asks for no cursor, Load older revisions reads the page
 * after the cursor under the rows already there, and a page that fails keeps
 * them and says so apart from a refetch that failed.
 */
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { BotDocumentRevisionEntity, type BotRevisionPage } from '../../modules/bots/bot.entity';
import { useSuspenseBotRevisions } from '../bots.queries';
import { fakeKernel } from './fake-kernel';

const at = new Date('2026-10-01T00:00:00Z');

function revision(number: number): BotDocumentRevisionEntity {
  return new BotDocumentRevisionEntity(
    `r${number}`,
    'instructions',
    number,
    '',
    'user',
    '',
    null,
    at,
  );
}

type FindRevisions = (id: string, name: string, cursor?: string) => Promise<BotRevisionPage>;

function setup(findRevisions: FindRevisions) {
  const app = fakeKernel({ [TOKENS.BotsRepository]: { findRevisions: vi.fn(findRevisions) } });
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
  return renderHook(() => useSuspenseBotRevisions('bot-1', 'instructions'), { wrapper });
}

const numbers = (rows: readonly BotDocumentRevisionEntity[]) => rows.map((row) => row.revision);

describe('useSuspenseBotRevisions', () => {
  // What breaks this: the history read as one page with nothing to reach the
  // rest, or Load older asking again without the cursor (the newest page twice).
  it('reads the older page after the cursor under the rows already there, and keeps them when it fails', async () => {
    let failNext = true;
    const findRevisions = vi.fn<FindRevisions>(async (_id, _name, cursor) => {
      if (!cursor) return { revisions: [revision(3), revision(2)], nextCursor: 'below-2' };
      if (failNext) throw new Error('down');
      return { revisions: [revision(1)], nextCursor: null };
    });
    const { result } = setup(findRevisions);
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(numbers(result.current.revisions)).toEqual([3, 2]);
    expect(findRevisions).toHaveBeenLastCalledWith('bot-1', 'instructions', undefined);
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.moreError).not.toBeNull());
    expect(numbers(result.current.revisions)).toEqual([3, 2]);
    expect(result.current.error).toBeNull();

    failNext = false;
    act(() => result.current.loadMore());
    await waitFor(() => expect(numbers(result.current.revisions)).toEqual([3, 2, 1]));
    expect(findRevisions).toHaveBeenLastCalledWith('bot-1', 'instructions', 'below-2');
    expect(result.current.moreError).toBeNull();
    expect(result.current.hasMore).toBe(false);
  });
});
