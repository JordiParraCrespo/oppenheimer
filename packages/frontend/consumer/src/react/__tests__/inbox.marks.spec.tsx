import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { InboxMarkEntity } from '../../modules/inbox/inbox-mark.entity';
import type { TaskWalk } from '../../modules/tasks/task-list';
import { taskEntity } from '../../testing';
import { botsKeys } from '../bots.keys';
import { useInboxCount, usePutInboxMark, useSuspenseInbox } from '../inbox.queries';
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

function harness(
  approvals: () => unknown[],
  done: ReadonlySet<string>,
  inbox: Record<string, unknown> = {},
  tasks: TaskWalk = { tasks: [], stoppedShort: null },
) {
  const findEvery = vi.fn().mockResolvedValue(tasks);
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
      ...inbox,
    },
    [TOKENS.ProjectsRepository]: {
      findEvery: vi.fn().mockResolvedValue({ items: [], stoppedShort: null }),
    },
    [TOKENS.WhatsappRepository]: { findAccounts: vi.fn().mockResolvedValue([]) },
    [TOKENS.MailRepository]: { findConnections: vi.fn().mockResolvedValue([]) },
    [TOKENS.TasksRepository]: { findEvery },
    [TOKENS.PullRequestsRepository]: { queue: vi.fn() },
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
  return { lookupMarks, findEvery, queryClient, wrapper };
}

/** The rail's count, every value it drew, and `extra` beside it in the same render. */
function setup<T = null>(
  approvals: () => unknown[],
  done: ReadonlySet<string>,
  inbox: Record<string, unknown> = {},
  useExtra: () => T = () => null as T,
) {
  const { wrapper, ...rest } = harness(approvals, done, inbox);
  const counts: (number | undefined)[] = [];
  const hook = renderHook(
    () => {
      const count = useInboxCount(NOW);
      counts.push(count);
      return { count, extra: useExtra() };
    },
    { wrapper },
  );
  return { ...hook, ...rest, counts };
}

/** The Inbox as its page reads it, under Suspense: `null` until it has drawn. */
function setupInbox(approvals: () => unknown[], tasks?: TaskWalk) {
  const { wrapper, ...rest } = harness(approvals, new Set(), {}, tasks);
  const hook = renderHook(() => useSuspenseInbox(NOW), { wrapper });
  return { ...hook, ...rest };
}

describe('the Inbox and its marks', () => {
  it('asks the marks of the items it holds, and keeps an item marked done long ago hidden', async () => {
    const { result, lookupMarks } = setup(
      () => [approval('ap-old'), approval('ap-open')],
      new Set(['approval:ap-old']),
    );

    await waitFor(() => expect(result.current.count).toBe(1));
    expect(lookupMarks).toHaveBeenCalledTimes(1);
    expect([...lookupMarks.mock.calls[0][0]].sort()).toEqual([
      'approval:ap-old',
      'approval:ap-open',
    ]);
  });

  it('holds back an item a source brings later until the lookup answers for it, and never shows a done one', async () => {
    let pending = [approval('ap-1')];
    const { result, counts, lookupMarks, queryClient } = setup(
      () => pending,
      new Set(['approval:ap-2']),
    );
    await waitFor(() => expect(result.current.count).toBe(1));

    pending = [approval('ap-1'), approval('ap-2'), approval('ap-3')];
    await act(() => queryClient.refetchQueries({ queryKey: botsKeys.pendingApprovals() }));

    await waitFor(() => expect(result.current.count).toBe(2));
    expect(counts.filter((count) => count !== undefined && count > 2)).toEqual([]);
    expect(lookupMarks).toHaveBeenCalledTimes(2);
    expect([...lookupMarks.mock.calls[1][0]].sort()).toEqual([
      'approval:ap-1',
      'approval:ap-2',
      'approval:ap-3',
    ]);
  });

  it('keeps the items the lookup answered on screen while it reads again for a new key', async () => {
    let pending = [approval('ap-1')];
    const { result, counts, lookupMarks, queryClient } = setup(() => pending, new Set());
    await waitFor(() => expect(result.current.count).toBe(1));

    pending = [approval('ap-1'), approval('ap-2')];
    await act(() => queryClient.refetchQueries({ queryKey: botsKeys.pendingApprovals() }));
    await waitFor(() => expect(result.current.count).toBe(2));

    let answer: (marks: InboxMarkEntity[]) => void = () => {};
    lookupMarks.mockImplementationOnce(
      () => new Promise<InboxMarkEntity[]>((resolve) => (answer = resolve)),
    );
    const settled = counts.length;
    pending = [approval('ap-1'), approval('ap-2'), approval('ap-3')];
    await act(() => queryClient.refetchQueries({ queryKey: botsKeys.pendingApprovals() }));
    await waitFor(() => expect(lookupMarks).toHaveBeenCalledTimes(3));
    expect(counts.slice(settled).filter((count) => count === undefined || count < 2)).toEqual([]);

    await act(async () => answer([]));
    await waitFor(() => expect(result.current.count).toBe(3));
    expect(counts.slice(settled).filter((count) => count === undefined || count < 2)).toEqual([]);
  });

  it('keeps a mark written while the lookup reads again: its late answer does not undo it', async () => {
    const done = new Set<string>();
    let pending = [approval('ap-1'), approval('ap-2')];
    const putMark = vi.fn(async (itemKey: string) => {
      done.add(itemKey);
      return new InboxMarkEntity(itemKey, 'done', null, new Date());
    });
    const { result, lookupMarks, queryClient } = setup(
      () => pending,
      done,
      { putMark },
      () => usePutInboxMark(),
    );
    await waitFor(() => expect(result.current.count).toBe(2));

    // The lookup for ap-3 read the marks before ap-1 was marked done.
    let answer: (marks: InboxMarkEntity[]) => void = () => {};
    lookupMarks.mockImplementationOnce(
      () => new Promise<InboxMarkEntity[]>((resolve) => (answer = resolve)),
    );
    pending = [approval('ap-1'), approval('ap-2'), approval('ap-3')];
    await act(() => queryClient.refetchQueries({ queryKey: botsKeys.pendingApprovals() }));
    await waitFor(() => expect(lookupMarks).toHaveBeenCalledTimes(2));

    await act(() => result.current.extra.mutateAsync({ itemKey: 'approval:ap-1', mark: 'done' }));
    await waitFor(() => expect(result.current.count).toBe(1));
    await act(async () => {
      answer([]);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current.count).toBe(1);

    // The next key a source brings reads every key again, ap-3 with it.
    pending = [approval('ap-1'), approval('ap-2'), approval('ap-3'), approval('ap-4')];
    await act(() => queryClient.refetchQueries({ queryKey: botsKeys.pendingApprovals() }));
    await waitFor(() => expect(result.current.count).toBe(3));
  });

  it('shows a lookup that fails as the error, keeping what it answered before', async () => {
    let pending = [approval('ap-1')];
    const { result, lookupMarks, queryClient } = setupInbox(() => pending);
    await waitFor(() => expect(result.current?.open).toHaveLength(1));

    const failure = new Error('lookup failed');
    lookupMarks.mockRejectedValueOnce(failure);
    pending = [approval('ap-1'), approval('ap-2')];
    await act(() => queryClient.refetchQueries({ queryKey: botsKeys.pendingApprovals() }));

    await waitFor(() => expect(result.current?.error).toBe(failure));
    expect(result.current?.open).toHaveLength(1);
  });

  // A key is unasked until a lookup answers for it, so one that left and came
  // back after a failed lookup is asked again, or its item stays hidden.
  it('asks again for a key that comes back after the lookup for it failed', async () => {
    let pending = [approval('ap-1')];
    const { result, lookupMarks, queryClient } = setupInbox(() => pending);
    // The query cache tells its readers on the next tick: each read is drawn before the next.
    const read = () =>
      act(async () => {
        await queryClient.refetchQueries({ queryKey: botsKeys.pendingApprovals() });
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    await waitFor(() => expect(result.current?.open).toHaveLength(1));

    lookupMarks.mockRejectedValueOnce(new Error('lookup failed'));
    pending = [approval('ap-1'), approval('ap-2')];
    await read();
    await waitFor(() => expect(result.current?.error).toBeTruthy());

    pending = [approval('ap-1')];
    await read();
    pending = [approval('ap-1'), approval('ap-2')];
    await read();
    await waitFor(() => expect(result.current?.open).toHaveLength(2));
  });

  it('lists the agents’ tasks it asked the API for, and says when their walk stopped short', async () => {
    const made = taskEntity({
      id: 't-1',
      projectId: 'p-1',
      rank: 'V',
      title: 'Rotate the keys',
      createdAt: LONG_AGO,
      updatedAt: LONG_AGO,
      origin: 'agent',
    });
    const short = new Error('Not every task could be loaded');
    const { result, findEvery } = setupInbox(() => [], { tasks: [made], stoppedShort: short });

    await waitFor(() => expect(result.current?.open).toHaveLength(1));
    expect(findEvery).toHaveBeenCalledWith({ awaitingTriage: true });
    expect(result.current?.error).toBe(short);
  });
});
