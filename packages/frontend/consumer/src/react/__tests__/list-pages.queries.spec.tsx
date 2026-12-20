import { defaultQueryClientOptions, OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import type { BotRoutineEntity } from '../../modules/bots/bot.entity';
import type {
  RepositoryPage,
  WatchedRepository,
} from '../../modules/pull-requests/pull-request.entity';
import { useBotNextRoutines, useSuspenseBotRoutines } from '../bot-routines.queries';
import {
  useSuspenseWatchedRepositories,
  useWatchedRepositoryCount,
} from '../pull-requests.queries';
import { fakeKernel } from './fake-kernel';

/**
 * A bot's routines and the watched repositories were each read whole in one
 * answer, and the console counted, sorted and sliced it in the browser. Each is now read a page at a time: the API orders and counts, Load
 * more reads the next page, and a count is the API's total, not the rows on
 * screen.
 */

function setup(services: Record<symbol, unknown>) {
  const app = fakeKernel(services);
  // The console's own defaults: its stale window is what lets two readers share one answer.
  const queryClient = new QueryClient({ defaultOptions: defaultQueryClientOptions(60_000) });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>
          <Suspense>{children}</Suspense>
        </OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper };
}

const routine = (id: string) => ({ id, isRunning: false }) as BotRoutineEntity;
const routinePage = (ids: string[], page: number, pages: number) => ({
  items: ids.map(routine),
  total: pages * ids.length,
  page,
  limit: 25,
  pages,
});

const repository = (githubRepoId: number) =>
  ({
    installationId: 'i-1',
    githubRepoId,
    fullName: `acme/repo-${githubRepoId}`,
    isPrivate: false,
    watching: true,
  }) as WatchedRepository;
const repositoryPage = (ids: number[], page: number, total: number): RepositoryPage => ({
  items: ids.map(repository),
  total,
  page,
  limit: 25,
  pages: Math.ceil(total / 25),
});

describe("a bot's routines", () => {
  it('reads them a page at a time, and the next page on Load more', async () => {
    const findRoutines = vi
      .fn()
      .mockResolvedValueOnce(routinePage(['r-1'], 1, 2))
      .mockResolvedValueOnce(routinePage(['r-2'], 2, 2));
    const { wrapper } = setup({ [TOKENS.BotsRepository]: { findRoutines } });
    const { result } = renderHook(() => useSuspenseBotRoutines('bot-1'), { wrapper });
    await waitFor(() => expect(result.current?.rows).toHaveLength(1));
    expect(result.current.total).toBe(2);

    act(() => result.current.loadMore());

    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(['r-1', 'r-2']));
    expect(result.current.hasMore).toBe(false);
    expect(findRoutines.mock.calls).toEqual([
      ['bot-1', { page: 1, limit: 25 }],
      ['bot-1', { page: 2, limit: 25 }],
    ]);
  });

  it('asks the API for the two that run next, in its order', async () => {
    const findRoutines = vi.fn().mockResolvedValue(routinePage(['r-9', 'r-1'], 1, 4));
    const { wrapper } = setup({ [TOKENS.BotsRepository]: { findRoutines } });
    const { result } = renderHook(() => useBotNextRoutines('bot-1'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(findRoutines).toHaveBeenCalledWith('bot-1', { order: 'next', limit: 2 });
    expect(result.current.data?.items.map((row) => row.id)).toEqual(['r-9', 'r-1']);
    expect(result.current.data?.total).toBe(8);
  });
});

describe('the watched repositories', () => {
  it("counts every watched one from the API's total, on the read Settings lists them with", async () => {
    const repositories = vi.fn().mockResolvedValue(repositoryPage([1, 2], 1, 140));
    const { wrapper } = setup({ [TOKENS.PullRequestsRepository]: { repositories } });
    const { result } = renderHook(
      () => ({ list: useSuspenseWatchedRepositories(), count: useWatchedRepositoryCount() }),
      { wrapper },
    );

    await waitFor(() => expect(result.current?.count.data).toBe(140));

    expect(result.current.list.rows).toHaveLength(2);
    expect(result.current.list.hasMore).toBe(true);
    expect(repositories).toHaveBeenCalledTimes(1);
    expect(repositories).toHaveBeenCalledWith({ watching: true, page: 1, limit: 25 });
  });
});
