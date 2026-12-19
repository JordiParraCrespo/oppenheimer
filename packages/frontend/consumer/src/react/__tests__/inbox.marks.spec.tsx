import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { InboxMarkEntity } from '../../modules/inbox/inbox-mark.entity';
import { botsKeys } from '../bots.keys';
import { useInboxCount } from '../inbox.queries';
import { fakeKernel } from './fake-kernel';

/**
 * The Inbox read the caller's newest 1000 marks, so past 1000 an older
 * `done` dropped out of the read and its item came back as if never handled.
 * It asks for the marks of the items its sources hold, by key, however old
 * they are; an item a source brings later is held back until its own mark
 * is known, so a done one never shows for a moment.
 */

const NOW = Date.parse('2026-11-10T12:00:00Z');
const LONG_AGO = new Date('2025-01-01T00:00:00Z');

function approval(id: string) {
  return {
    id,
    isPending: true,
    concernsSessionId: null,
    createdAt: new Date('2026-11-10T11:00:00Z'),
  };
}

function setup(approvals: () => unknown[], done: ReadonlySet<string>) {
  const lookupMarks = vi.fn(async (keys: readonly string[]) =>
    keys
      .filter((key) => done.has(key))
      .map((key) => new InboxMarkEntity(key, 'done', null, LONG_AGO)),
  );
  const app = fakeKernel({
    [TOKENS.SessionsService]: { findAll: vi.fn().mockResolvedValue([]) },
    [TOKENS.BotsRepository]: {
      findWorkspacePendingApprovals: vi.fn(async () => approvals()),
      findWorkspaceNotices: vi.fn().mockResolvedValue([]),
    },
    [TOKENS.AutomationsRepository]: {
      findEveryRun: vi.fn().mockResolvedValue({ items: [], stoppedShort: null }),
    },
    [TOKENS.InboxRepository]: {
      lookupMarks,
      findOpenReports: vi.fn().mockResolvedValue({ reports: [], stoppedShort: null }),
    },
    [TOKENS.ProjectsRepository]: { findAll: vi.fn().mockResolvedValue([]) },
    [TOKENS.TasksRepository]: { findAll: vi.fn().mockResolvedValue([]) },
    [TOKENS.PullRequestsRepository]: { queue: vi.fn() },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  const counts: (number | undefined)[] = [];
  const hook = renderHook(
    () => {
      const count = useInboxCount(NOW);
      counts.push(count);
      return count;
    },
    { wrapper },
  );
  return { ...hook, counts, lookupMarks, queryClient };
}

describe('the Inbox and its marks', () => {
  it('asks the marks of the items it holds, and keeps an item marked done long ago hidden', async () => {
    const { result, lookupMarks } = setup(
      () => [approval('ap-old'), approval('ap-open')],
      new Set(['approval:ap-old']),
    );

    await waitFor(() => expect(result.current).toBe(1));
    expect(lookupMarks).toHaveBeenCalledTimes(1);
    expect([...lookupMarks.mock.calls[0][0]].sort()).toEqual([
      'approval:ap-old',
      'approval:ap-open',
    ]);
  });

  it('holds back an item a source brings later until its mark is known, and never shows a done one', async () => {
    let pending = [approval('ap-1')];
    const { result, counts, lookupMarks, queryClient } = setup(
      () => pending,
      new Set(['approval:ap-2']),
    );
    await waitFor(() => expect(result.current).toBe(1));

    pending = [approval('ap-1'), approval('ap-2'), approval('ap-3')];
    await act(() => queryClient.refetchQueries({ queryKey: botsKeys.pendingApprovals() }));

    await waitFor(() => expect(result.current).toBe(2));
    expect(counts.filter((count) => count !== undefined && count > 2)).toEqual([]);
    expect([...lookupMarks.mock.calls[1][0]]).toEqual(['approval:ap-2', 'approval:ap-3']);
  });

  it('keeps the items an earlier gap answered while the next gap loads', async () => {
    let pending = [approval('ap-1')];
    const { result, counts, lookupMarks, queryClient } = setup(() => pending, new Set());
    await waitFor(() => expect(result.current).toBe(1));

    pending = [approval('ap-1'), approval('ap-2')];
    await act(() => queryClient.refetchQueries({ queryKey: botsKeys.pendingApprovals() }));
    await waitFor(() => expect(result.current).toBe(2));

    let answer: (marks: InboxMarkEntity[]) => void = () => {};
    lookupMarks.mockImplementationOnce(
      () => new Promise<InboxMarkEntity[]>((resolve) => (answer = resolve)),
    );
    const settled = counts.length;
    pending = [approval('ap-1'), approval('ap-2'), approval('ap-3')];
    await act(() => queryClient.refetchQueries({ queryKey: botsKeys.pendingApprovals() }));
    await waitFor(() => expect(lookupMarks).toHaveBeenCalledTimes(3));
    expect(counts.slice(settled).filter((count) => count !== undefined && count < 2)).toEqual([]);

    await act(async () => answer([]));
    await waitFor(() => expect(result.current).toBe(3));
    expect(counts.slice(settled).filter((count) => count !== undefined && count < 2)).toEqual([]);
  });
});
