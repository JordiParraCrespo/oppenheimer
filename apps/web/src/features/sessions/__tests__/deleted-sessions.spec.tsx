import { sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeletedSessions } from '../sections/deleted-sessions';

/**
 * The sidebar's Deleted section draws the closed sessions the API pages and
 * searches. What it guards: a section read before anyone opens it, a count
 * the API never gave, a failed page that takes the rows already drawn with
 * it, and a failed search drawn as "nothing matches".
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { query?: string; count?: number }) =>
      options?.query !== undefined ? `${key}:${options.query}` : key,
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useErrorMessage: () => (_error: unknown, fallback: string) => ({ message: fallback }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...props }: { children?: React.ReactNode }) => <a {...props}>{children}</a>,
  useRouterState: () => false,
}));

const closed = vi.hoisted(() => vi.fn());

vi.mock('@oppenheimer/frontend-consumer/react', () => ({ useClosedSessions: closed }));

function list(patch: Record<string, unknown> = {}) {
  return {
    rows: [],
    total: 0,
    hasMore: false,
    loadMore: vi.fn(),
    loadingMore: false,
    moreError: null,
    error: null,
    read: true,
    failed: null,
    retry: vi.fn(),
    searching: false,
    ...patch,
  };
}

const rows = [
  sessionEntity({ id: 'a', name: 'Fix login', lifecycle: 'resolved' }),
  sessionEntity({ id: 'b', name: 'Bump deps', lifecycle: 'resolved' }),
];

afterEach(() => {
  cleanup();
  closed.mockReset();
});

describe('DeletedSessions', () => {
  it('reads nothing while folded, and on opening draws the page with the API’s count', () => {
    closed.mockImplementation((_search: unknown, { enabled }: { enabled: boolean }) =>
      enabled ? list({ rows, total: 7, hasMore: true }) : list({ read: false }),
    );
    render(<DeletedSessions query="" />);

    expect(closed).toHaveBeenLastCalledWith({ term: '', unassigned: false }, { enabled: false });
    expect(screen.queryByText('Fix login')).toBeNull();
    expect(screen.queryByText('7')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /sessions.sidebar.deleted.title/ }));

    expect(closed).toHaveBeenLastCalledWith({ term: '', unassigned: false }, { enabled: true });
    expect(screen.getByText('Fix login')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'sessions.sidebar.deleted.loadMore' })).toBeTruthy();
  });

  it('keeps the rows read when the next page fails, with Try again in place of Load more', () => {
    const loadMore = vi.fn();
    closed.mockReturnValue(
      list({ rows, total: 7, hasMore: true, loadMore, moreError: new Error('down') }),
    );
    render(<DeletedSessions query="" />);
    fireEvent.click(screen.getByRole('button', { name: /sessions.sidebar.deleted.title/ }));

    expect(screen.getByText('Fix login')).toBeTruthy();
    expect(screen.getByText('Bump deps')).toBeTruthy();
    expect(screen.getByText('sessions.sidebar.deleted.moreFailed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(loadMore).toHaveBeenCalled();
  });

  it('opens on a settled search, and says a failed search failed rather than that nothing matched', async () => {
    const retry = vi.fn();
    closed.mockImplementation((q: string) =>
      q ? list({ read: false, failed: new Error('down'), retry }) : list({ read: false }),
    );
    render(<DeletedSessions query="  fix " />);

    await waitFor(() =>
      expect(closed).toHaveBeenLastCalledWith(
        { term: 'fix', unassigned: false },
        { enabled: true },
      ),
    );
    expect(screen.getByText('sessions.sidebar.deleted.searchFailed')).toBeTruthy();
    expect(screen.queryByText(/sessions.sidebar.deleted.noMatches/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(retry).toHaveBeenCalled();
  });

  it('says no deleted session matches only once the search has answered', async () => {
    closed.mockImplementation((q: string) =>
      q ? list({ rows: [], total: 0 }) : list({ read: false }),
    );
    render(<DeletedSessions query="zzz" />);

    expect(
      await screen.findByText('sessions.sidebar.deleted.noMatches:zzz', undefined, {
        timeout: 2_000,
      }),
    ).toBeTruthy();
  });
});
