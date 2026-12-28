import { activeAccountStore } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { useInboxCount, useInboxPullsShown, useSuspenseInbox } from '../inbox.queries';
import { fakeKernel } from './fake-kernel';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
const ACCOUNT = 'account-1';
activeAccountStore.setState({ accountId: ACCOUNT });

/**
 * The agents open their pull requests under the reader's account, so every
 * one of them sat in the Inbox as the reader's to merge, and buried what
 * actually needed them. Pull requests are listed only once the reader turns
 * them on, and until then they are not even read.
 */

const ready = {
  scope: 'mine',
  blocker: null,
  githubRepoId: 7,
  number: 802,
  headSha: 'abc',
  openedAt: new Date('2026-11-10T10:00:00Z'),
};
const NOW = Date.parse('2026-11-10T12:00:00Z');

function harness(answer: Record<string, unknown> = {}) {
  const queue = vi.fn(async (scope: string) => ({
    items: scope === 'mine' ? [ready] : [],
    syncing: false,
    stoppedShort: null,
    ...answer,
  }));
  const app = fakeKernel({
    [TOKENS.SessionsService]: { findAll: vi.fn().mockResolvedValue([]) },
    [TOKENS.BotsRepository]: {
      findWorkspacePendingApprovals: vi.fn().mockResolvedValue([]),
      findWorkspaceNotices: vi.fn().mockResolvedValue([]),
    },
    [TOKENS.AutomationsRepository]: {
      findEveryRun: vi.fn().mockResolvedValue({ items: [], stoppedShort: null }),
    },
    [TOKENS.InboxRepository]: {
      lookupMarks: vi.fn().mockResolvedValue([]),
      findOpenReports: vi.fn().mockResolvedValue({ reports: [], stoppedShort: null }),
    },
    [TOKENS.ProjectsRepository]: {
      findEvery: vi.fn().mockResolvedValue({ items: [], stoppedShort: null }),
    },
    [TOKENS.WhatsappRepository]: { findAccounts: vi.fn().mockResolvedValue([]) },
    [TOKENS.MailRepository]: { findConnections: vi.fn().mockResolvedValue([]) },
    [TOKENS.TasksRepository]: {
      findEvery: vi.fn().mockResolvedValue({ tasks: [], stoppedShort: null }),
    },
    [TOKENS.PullRequestsRepository]: { queue },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>
          <Suspense fallback={null}>{children}</Suspense>
        </OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper, queue };
}

function setup() {
  const { wrapper, queue } = harness();
  const hook = renderHook(() => ({ count: useInboxCount(NOW), pulls: useInboxPullsShown() }), {
    wrapper,
  });
  return { ...hook, queue };
}

describe('the Inbox and pull requests', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('leaves a pull request ready to merge out, and never reads the queue, until shown', async () => {
    const { result, queue } = setup();
    await waitFor(() => expect(result.current.count).toBe(0));
    expect(queue).not.toHaveBeenCalled();
    expect(result.current.pulls[0]).toBe(false);
  });

  it('counts it once the reader shows pull requests, and remembers the choice', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.count).toBe(0));

    act(() => result.current.pulls[1](true));
    await waitFor(() => expect(result.current.count).toBe(1));
    expect(localStorage.getItem(`${ACCOUNT}:oppenheimer.inbox.pulls`)).toBe('true');

    act(() => result.current.pulls[1](false));
    await waitFor(() => expect(result.current.count).toBe(0));
  });

  // A queue still being read from GitHub drawn as all there is reads as
  // "nothing needs you"; a walk that stopped short dropped rows without a word.
  it('says, once they are shown, when the pull requests may not be all of them, and why', async () => {
    const stopped = new Error('Not every pull request could be loaded');
    const { wrapper } = harness({ syncing: true, stoppedShort: stopped });
    const { result } = renderHook(
      () => ({ inbox: useSuspenseInbox(NOW), pulls: useInboxPullsShown() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current.inbox.pullsSyncing).toBe(false);

    act(() => result.current.pulls[1](true));

    await waitFor(() => expect(result.current?.inbox.pullsSyncing).toBe(true));
    expect(result.current.inbox.error).toBe(stopped);
  });
});
