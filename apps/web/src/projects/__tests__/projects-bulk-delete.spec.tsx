import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectsList } from '../screens/projects/projects-list';

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, options?: { count?: number; name?: string }) =>
      [key, options?.count, options?.name].filter((part) => part !== undefined).join(':'),
  }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...props }: { children?: ReactNode }) => (
    <a href="/project" {...props}>
      {children}
    </a>
  ),
}));

const api = vi.hoisted(() => ({
  archive: vi.fn<(id: string) => Promise<unknown>>(),
  loadMore: vi.fn(),
  projects: [] as { name: string }[],
  sessions: [] as unknown[] | undefined,
  searched: [] as unknown[],
  hasMore: false,
  moreError: null as Error | null,
  /** The sessions read failed before it ever answered. */
  sessionsError: null as Error | null,
  refetchSessions: vi.fn(),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  // The API's search, as the double runs it: the name holds the term.
  useSuspenseProjectFeed: (search: { term: string }) => {
    api.searched.push(search);
    return {
      rows: api.projects.filter((row) =>
        row.name.toLowerCase().includes(search.term.toLowerCase()),
      ),
      total: api.projects.length,
      hasMore: api.hasMore,
      loadMore: api.loadMore,
      loadingMore: false,
      moreError: api.moreError,
      error: null,
    };
  },
  useSessions: ({ select }: { select: (rows: unknown) => unknown }) =>
    api.sessionsError
      ? {
          data: undefined,
          isError: true,
          error: api.sessionsError,
          refetch: api.refetchSessions,
        }
      : {
          // As TanStack does, `select` runs only on an answer.
          data: api.sessions && select(api.sessions),
          isError: false,
          error: null,
          refetch: api.refetchSessions,
        },
  useArchiveProject: () => ({ mutateAsync: api.archive }),
}));

vi.mock('@oppenheimer/frontend-web', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-web')>()),
  notifySuccess: vi.fn(),
}));

function project(id: string, name: string, isUnassigned = false) {
  return { id, name, isUnassigned, repositories: [] };
}

beforeEach(() => {
  api.archive.mockReset();
  api.projects = [
    project('p1', 'Atlas'),
    project('p2', 'Coverd'),
    project('p3', 'Busy'),
    project('un', 'Unassigned', true),
  ];
  api.sessions = [{ projectId: 'p3', state: 'working' }];
  api.searched = [];
  api.hasMore = false;
  api.moreError = null;
  api.loadMore.mockReset();
  api.sessionsError = null;
  api.refetchSessions.mockReset();
});

afterEach(cleanup);

describe('Projects bulk delete', () => {
  it('offers no checkbox for Unassigned or a project an open session holds', () => {
    render(<ProjectsList onNew={vi.fn()} />);
    expect(
      screen.getByRole('checkbox', { name: 'projects.selection.selectOne:Atlas' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('checkbox', { name: 'projects.selection.selectOne:Coverd' }),
    ).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Busy/ })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /projects.unassigned/ })).toBeNull();
  });

  it('picks by checkbox, then by a click on a card, and deletes every one picked', async () => {
    api.archive.mockResolvedValue({});
    render(<ProjectsList onNew={vi.fn()} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'projects.selection.selectOne:Atlas' }));
    // Once one is picked, a click on another card picks it instead of opening it.
    fireEvent.click(screen.getByText('Coverd'));
    expect(screen.getByText('projects.selection.count:2')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'common.selection.delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'projects.deleteProjects.confirm:2' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.archive.mock.calls.map(([id]) => id).sort()).toEqual(['p1', 'p2']);
  });

  it('keeps the ones a delete failed on picked, and says how many', async () => {
    api.archive.mockImplementation((id) =>
      id === 'p2' ? Promise.reject(new Error('refused')) : Promise.resolve({}),
    );
    render(<ProjectsList onNew={vi.fn()} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'projects.selection.selectOne:Atlas' }));
    fireEvent.click(screen.getByRole('button', { name: 'common.selection.selectAll' }));
    fireEvent.click(screen.getByRole('button', { name: 'common.selection.delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'projects.deleteProjects.confirm:2' }));

    expect(await screen.findByText('projects.deleteProjects.partial:1')).toBeTruthy();
    expect(screen.getByText('projects.selection.count:1')).toBeTruthy();
  });

  it('narrows the cards to a search, and Select all reaches only the ones in view', () => {
    render(<ProjectsList query="co" onNew={vi.fn()} />);
    expect(screen.getByText('Coverd')).toBeTruthy();
    expect(screen.queryByText('Atlas')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'projects.selection.selectOne:Coverd' }));
    expect(screen.getByText('projects.selection.count:1')).toBeTruthy();
  });

  it('says nothing matches when a search hides every card, not that there are no projects', () => {
    render(<ProjectsList query="zzz" onNew={vi.fn()} />);
    expect(screen.getByText('common.search.noMatch')).toBeTruthy();
    expect(screen.queryByText('projects.list.empty')).toBeNull();
  });

  it('asks the API for the search, and offers no checkbox until the sessions answer', () => {
    api.sessions = undefined;
    render(<ProjectsList query="  50%_off  " onNew={vi.fn()} />);

    expect(api.searched).toContainEqual({ term: '50%_off', unassigned: false });
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('reads the next page with Load more', () => {
    api.hasMore = true;
    render(<ProjectsList onNew={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'projects.list.loadMore' }));
    expect(api.loadMore).toHaveBeenCalledOnce();
  });

  it('says a page that failed did, with Try again, keeping the cards read', () => {
    api.hasMore = true;
    api.moreError = new Error('down');
    render(<ProjectsList onNew={vi.fn()} />);

    expect(screen.getByText('Atlas')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(api.loadMore).toHaveBeenCalledOnce();
  });
});

/**
 * Each card's status and checkbox come from the sessions, read apart from the
 * projects. A regression drew a sessions read that failed as no sessions:
 * every project Idle, no checkbox, nothing said and no way to ask again.
 */
describe('Projects when the sessions read failed', () => {
  it('says so with Retry, and no card claims to be Idle', () => {
    api.sessionsError = new Error('down');
    render(<ProjectsList onNew={vi.fn()} />);

    expect(screen.queryByText('projects.list.status.idle')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(api.refetchSessions).toHaveBeenCalledOnce();
  });
});
