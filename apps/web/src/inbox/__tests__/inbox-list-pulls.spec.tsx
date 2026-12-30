import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxList } from '../inbox-list-body/inbox-list';

/**
 * The Inbox is the one place the pull request queue is drawn. While a
 * watched repository is still being read from GitHub the queue can be
 * short, and drawn as it is it read as "nothing needs you": the list says
 * the pull requests may not all be there yet, beside the rows or the empty
 * state. A read that failed over what is drawn says so with Try again,
 * which reads everything again.
 */

const state = vi.hoisted(() => ({
  open: [] as InboxItem[],
  error: null as Error | null,
  pullsSyncing: false,
  refresh: vi.fn(),
}));

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

vi.mock('@oppenheimer/frontend-consumer/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-consumer/react')>()),
  useInboxPullsShown: () => [true, vi.fn()],
  useRefreshInbox: () => ({ refresh: state.refresh, refreshing: false }),
}));

vi.mock('@oppenheimer/frontend-web', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-web')>()),
  SidebarToggle: () => null,
}));

vi.mock('../hooks/use-inbox-listing', () => ({
  useInboxListing: () => ({
    inbox: {
      open: state.open,
      done: [],
      snoozed: [],
      projects: [],
      answered: new Set(),
      error: state.error,
      pullsSyncing: state.pullsSyncing,
    },
    search: {
      item: null,
      query: '',
      filter: { type: 'all', project: null },
      showDone: false,
      dirty: false,
      setQuery: vi.fn(),
    },
    open: state.open,
    done: [],
    current: null,
    visit: { later: [], done: [], doneItems: {}, cleared: [], following: {} },
  }),
}));

vi.mock('../hooks/use-inbox-marks', () => ({
  useInboxMarks: () => ({ error: null, dismiss: vi.fn(), apply: vi.fn() }),
}));

vi.mock('../hooks/use-inbox-keys', () => ({ useInboxSelectKeys: () => undefined }));

beforeEach(() => {
  // The console from 768px: the list is the sidebar.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('min-width'),
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  state.error = null;
  state.pullsSyncing = false;
  state.refresh.mockClear();
});

describe('the Inbox list and the pull request queue', () => {
  it('says the pull requests may not all be there while GitHub is still being read', () => {
    state.pullsSyncing = true;

    render(<InboxList />);

    expect(screen.getByRole('status').textContent).toBe('inbox.list.pullsSyncing');
    // Still the empty state beside it: nothing else needs the reader.
    expect(screen.getByText('inbox.list.emptyTitle')).toBeTruthy();
  });

  it('draws an empty Inbox as empty once every repository has been read', () => {
    render(<InboxList />);

    expect(screen.getByText('inbox.list.emptyTitle')).toBeTruthy();
    expect(screen.queryByText('inbox.list.pullsSyncing')).toBeNull();
  });

  it('says a read failed over what is drawn, and Try again reads everything again', () => {
    state.error = new Error('Not every pull request could be loaded');

    render(<InboxList />);

    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(state.refresh).toHaveBeenCalledTimes(1);
  });
});
