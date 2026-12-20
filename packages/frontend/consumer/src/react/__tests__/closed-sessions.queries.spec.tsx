import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { sessionSearchOf } from '../../modules/sessions';
import { sessionEntity } from '../../testing';
import { useClosedSessions } from '../closed-sessions.queries';
import { fakeKernel } from './fake-kernel';

function setup(service: { findClosedPage: unknown }) {
  const app = fakeKernel({ [TOKENS.SessionsService]: service });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper, queryClient };
}

const none = sessionSearchOf('', 'Unassigned');
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('useClosedSessions', () => {
  const closed = (id: string) => sessionEntity({ id, lifecycle: 'resolved' });

  /**
   * The Deleted section reads a page and then the next by its cursor: a
   * second page read from the start again would draw the first page twice,
   * and a heading counted from the rows read would claim a total it has not
   * read.
   */
  it('reads the next page by cursor, keeps the first page’s count, and draws each row once', async () => {
    const findClosedPage = vi
      .fn()
      .mockResolvedValueOnce({ items: [closed('a'), closed('b')], total: 3, nextCursor: 'c1' })
      .mockResolvedValueOnce({ items: [closed('b'), closed('c')], total: null, nextCursor: null });
    const { wrapper } = setup({ findClosedPage });
    const { result } = renderHook(() => useClosedSessions(none), { wrapper });

    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(['a', 'b']));
    expect(result.current.total).toBe(3);
    expect(result.current.hasMore).toBe(true);

    result.current.loadMore();
    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(['a', 'b', 'c']));
    expect(findClosedPage).toHaveBeenLastCalledWith({ cursor: 'c1' });
    expect(result.current.total).toBe(3);
    expect(result.current.hasMore).toBe(false);
  });

  /** A next page that fails must not take the rows already drawn with it. */
  it('keeps the rows read when the next page fails, and says so', async () => {
    const findClosedPage = vi
      .fn()
      .mockResolvedValueOnce({ items: [closed('a')], total: 2, nextCursor: 'c1' })
      .mockRejectedValueOnce(new Error('down'));
    const { wrapper } = setup({ findClosedPage });
    const { result } = renderHook(() => useClosedSessions(none), { wrapper });

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    result.current.loadMore();
    await waitFor(() => expect(result.current.moreError?.message).toBe('down'));
    expect(result.current.rows.map((row) => row.id)).toEqual(['a']);
    expect(result.current.failed).toBeNull();
  });

  /**
   * The search answers on the server: while the next search is on its way
   * the previous answer stays, and a search that fails is a failure, never
   * an empty list that reads as "nothing matches".
   */
  it('keeps the previous answer while a search is on its way, and fails a search as a failure', async () => {
    let answer: (page: unknown) => void = () => {};
    const findClosedPage = vi.fn((filter: { q?: string }) => {
      if (!filter.q) return Promise.resolve({ items: [closed('a')], total: 1, nextCursor: null });
      if (filter.q === 'fix') return new Promise((resolve) => (answer = resolve));
      return Promise.reject(new Error('down'));
    });
    const { wrapper } = setup({ findClosedPage });
    const { result, rerender } = renderHook(
      ({ q }) => useClosedSessions(sessionSearchOf(q, 'Unassigned')),
      {
        wrapper,
        initialProps: { q: '' },
      },
    );
    await waitFor(() => expect(result.current.rows).toHaveLength(1));

    rerender({ q: 'fix' });
    expect(result.current.searching).toBe(true);
    expect(result.current.rows.map((row) => row.id)).toEqual(['a']);
    answer({ items: [closed('f')], total: 1, nextCursor: null });
    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(['f']));
    expect(findClosedPage).toHaveBeenCalledWith({ q: 'fix', unassigned: false });

    rerender({ q: 'broken' });
    await waitFor(() => expect(result.current.failed?.message).toBe('down'));
    expect(result.current.rows).toEqual([]);
    expect(result.current.read).toBe(false);
  });

  /**
   * The Unassigned project is drawn in the reader's language; a search for
   * that label finds its live sessions, and asks the API for its deleted ones
   * the same way, keyed apart from a search that did not match it.
   */
  it('asks for the Unassigned project when the term matches its label', async () => {
    const findClosedPage = vi.fn().mockResolvedValue({ items: [], total: 0, nextCursor: null });
    const { wrapper } = setup({ findClosedPage });
    renderHook(() => useClosedSessions(sessionSearchOf(' sin asig ', 'Sin asignar')), { wrapper });
    await waitFor(() =>
      expect(findClosedPage).toHaveBeenCalledWith({ q: 'sin asig', unassigned: true }),
    );
  });

  it('asks nothing while it is not enabled', async () => {
    const findClosedPage = vi.fn();
    const { wrapper } = setup({ findClosedPage });
    renderHook(() => useClosedSessions(none, { enabled: false }), { wrapper });
    await pause(50);
    expect(findClosedPage).not.toHaveBeenCalled();
  });
});
