import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { useInstallationRepositoriesFor, useRepositoryBranchesFor } from '../installations.queries';
import { fakeKernel } from './fake-kernel';

/**
 * An installation can cover thousands of repositories, so a picker holds one
 * page and asks the API as the reader types. What it must not lose: the
 * repository already picked when it is not on the page (the chip would name
 * nothing), how many the page left out, and which repository a branch search
 * is for.
 */

function repo(githubRepoId: number, fullName: string) {
  return { githubRepoId, name: fullName.split('/')[1], fullName, defaultBranch: 'main' };
}

function setup() {
  const service = {
    repositories: vi.fn(async (_id: string, filter: { q?: string; ids?: number[] }) => {
      if (filter.ids) return { items: [repo(9, 'acme/far-away')], total: 1 };
      if (filter.q) return { items: [repo(2, 'acme/web')], total: 1 };
      return { items: [repo(1, 'acme/api'), repo(2, 'acme/web')], total: 120 };
    }),
    branches: vi.fn(async (_id: string, _repo: number, filter: { q?: string }) => ({
      items: [{ name: filter.q ? 'feat/login' : 'main', isDefault: !filter.q }],
      total: filter.q ? 1 : 300,
    })),
  };
  const app = fakeKernel({ [TOKENS.InstallationsRepository]: service });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper, service };
}

describe('useInstallationRepositoriesFor', () => {
  it('reads the picked repository off the page by id and counts what the page left out', async () => {
    const { wrapper, service } = setup();
    const { result } = renderHook(
      () => useInstallationRepositoriesFor(['i-1'], [{ installationId: 'i-1', githubRepoId: 9 }]),
      { wrapper },
    );

    await waitFor(() =>
      expect(result.current.repositories.map((row) => row.repository.githubRepoId)).toEqual([
        1, 2, 9,
      ]),
    );
    expect(result.current.more).toBe(118);
    expect(service.repositories).toHaveBeenCalledWith('i-1', { ids: [9], limit: 1 });
  });

  it('says the picked repository off the page failed to load, and retries that read', async () => {
    // A regression kept quiet and dropped it, so a repository still in the form could not be seen.
    const { wrapper, service } = setup();
    let failing = true;
    const page = service.repositories.getMockImplementation();
    service.repositories.mockImplementation(async (id, filter) => {
      if (filter.ids && failing) throw new Error('network down');
      return page ? page(id, filter) : { items: [], total: 0 };
    });
    const { result } = renderHook(
      () => useInstallationRepositoriesFor(['i-1'], [{ installationId: 'i-1', githubRepoId: 9 }]),
      { wrapper },
    );

    await waitFor(() => expect(result.current.error?.message).toBe('network down'));
    expect(result.current.repositories.map((row) => row.repository.githubRepoId)).toEqual([1, 2]);

    failing = false;
    act(() => result.current.retry());
    await waitFor(() =>
      expect(result.current.repositories.map((row) => row.repository.githubRepoId)).toEqual([
        1, 2, 9,
      ]),
    );
    expect(result.current.error).toBeNull();
  });

  it('asks the API for the typed search once typing settles', async () => {
    const { wrapper, service } = setup();
    const { result } = renderHook(() => useInstallationRepositoriesFor(['i-1']), { wrapper });
    await waitFor(() => expect(result.current.repositories).toHaveLength(2));

    act(() => result.current.search('  web '));

    await waitFor(() => expect(result.current.repositories).toHaveLength(1));
    expect(service.repositories).toHaveBeenLastCalledWith('i-1', { q: 'web', limit: 50 });
    expect(result.current.more).toBe(0);
  });
});

describe('useRepositoryBranchesFor', () => {
  it('searches the branches of the repository whose pane is open, and says how many the page left out', async () => {
    const { wrapper, service } = setup();
    const { result } = renderHook(
      () => useRepositoryBranchesFor([{ installationId: 'i-1', githubRepoId: 42 }]),
      { wrapper },
    );
    await waitFor(() => expect(result.current.more.get(42)).toBe(299));

    act(() => result.current.searchBranches(42, 'login'));

    await waitFor(() =>
      expect(result.current.byRepository.get(42)?.map((branch) => branch.name)).toEqual([
        'feat/login',
      ]),
    );
    expect(service.branches).toHaveBeenLastCalledWith('i-1', 42, { q: 'login', limit: 100 });
  });
});
