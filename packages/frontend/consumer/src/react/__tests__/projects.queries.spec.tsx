import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { ProjectEntity } from '../../modules/projects/project.entity';
import { projectsKeys } from '../projects.keys';
import {
  useArchiveProject,
  useCreateProject,
  useProject,
  useProjectOptions,
  useProjects,
  useProjectsSnapshot,
  useProjectsStoppedShort,
  useUpdateProject,
} from '../projects.queries';
import { fakeKernel } from './fake-kernel';

/**
 * The projects list is read by the project chip and the sidebar's groups at
 * once, so what matters is that a refetch that changed nothing hands them the
 * same rows, that an event handler can read it without subscribing, and that
 * every write refreshes it before the caller's own `onSuccess` runs.
 */

const AT = new Date('2026-10-01T09:00:00Z');
const project = (id: string, name = id) =>
  new ProjectEntity(id, name, id, false, null, null, [], AT, AT);
const walkOf = (items: ProjectEntity[], stoppedShort: Error | null = null) => ({
  items,
  stoppedShort,
});

function setup(service: Record<string, unknown>) {
  const app = fakeKernel({ [TOKENS.ProjectsRepository]: service });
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

describe('projectsKeys', () => {
  it('keeps the list under the root', () => {
    expect(projectsKeys.list().slice(0, 1)).toEqual(projectsKeys.all);
    // A write refreshes every read of the list by this one prefix.
    for (const key of [
      projectsKeys.list(),
      projectsKeys.options({ term: 'web', unassigned: false }),
      projectsKeys.feed({ term: '', unassigned: false }),
    ]) {
      expect(key.slice(0, 2)).toEqual(projectsKeys.lists());
    }
  });
});

describe('useProjects', () => {
  it('keeps the rows of a refetch that changed nothing, and replaces only the one that did', async () => {
    const findEvery = vi
      .fn()
      .mockResolvedValueOnce(walkOf([project('p-1'), project('p-2')]))
      .mockResolvedValue(walkOf([project('p-1'), project('p-2', 'Renamed')]));
    const { wrapper, queryClient } = setup({ findEvery });
    const { result } = renderHook(() => useProjects(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const first = result.current.data;

    await act(() => queryClient.refetchQueries({ queryKey: projectsKeys.list() }));

    await waitFor(() => expect(result.current.data?.[1]?.name).toBe('Renamed'));
    expect(result.current.data?.[0]).toBe(first?.[0]);
  });

  it('hands a narrowing select only what it picked', async () => {
    const { wrapper } = setup({ findEvery: vi.fn().mockResolvedValue(walkOf([project('p-1')])) });
    const { result } = renderHook(
      () => useProjects({ select: (rows) => rows.map((row) => row.id) }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.data).toEqual(['p-1']));
  });
});

describe('useProjectsStoppedShort', () => {
  it('says the walk ended before the last page, keeping the projects it read', async () => {
    const stopped = new Error('Not every project could be loaded');
    const { wrapper } = setup({
      findEvery: vi.fn().mockResolvedValue(walkOf([project('p-1')], stopped)),
    });
    const { result } = renderHook(
      () => ({ short: useProjectsStoppedShort(), rows: useProjects() }),
      {
        wrapper,
      },
    );

    await waitFor(() => expect(result.current.short).toBe(stopped));
    expect(result.current.rows.data?.map((row) => row.id)).toEqual(['p-1']);
  });
});

describe('useProjectOptions', () => {
  it('asks the API for the first matches of the settled search, wildcards and all', async () => {
    const findPage = vi.fn().mockResolvedValue({ items: [project('p-1')], total: 31, next: 'c' });
    const { wrapper } = setup({ findPage });
    const search = { term: '100%_😀', unassigned: true };
    const { result } = renderHook(() => useProjectOptions(search), { wrapper });

    await waitFor(() => expect(result.current.data?.total).toBe(31));
    expect(findPage).toHaveBeenCalledWith({ q: '100%_😀', unassigned: true, limit: 20 });
  });

  it('says the read failed instead of drawing no projects', async () => {
    const { wrapper } = setup({ findPage: vi.fn().mockRejectedValue(new Error('down')) });
    const { result } = renderHook(() => useProjectOptions(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

describe('useProject', () => {
  it('reads a pick no page holds by its id', async () => {
    const findById = vi.fn().mockResolvedValue(project('p-9', 'Far down'));
    const { wrapper } = setup({ findById });
    const { result } = renderHook(() => useProject('p-9'), { wrapper });

    await waitFor(() => expect(result.current.data?.name).toBe('Far down'));
    expect(findById).toHaveBeenCalledWith('p-9');
  });

  it('names a pick a page already read without waiting on its own read', async () => {
    const findPage = vi
      .fn()
      .mockResolvedValue({ items: [project('p-1', 'Web')], total: 1, next: null });
    const findById = vi.fn(() => new Promise<never>(() => undefined));
    const { wrapper } = setup({ findPage, findById });
    const { result } = renderHook(
      () => ({ options: useProjectOptions(), picked: useProject('p-1') }),
      {
        wrapper,
      },
    );

    await waitFor(() => expect(result.current.picked.data?.name).toBe('Web'));
  });

  it('asks nothing while no project is picked', () => {
    const findById = vi.fn();
    const { wrapper } = setup({ findById });
    renderHook(() => useProject(undefined), { wrapper });

    expect(findById).not.toHaveBeenCalled();
  });
});

describe('useProjectsSnapshot', () => {
  it('reads the cached list at call time, without fetching it', async () => {
    const findEvery = vi.fn();
    const { wrapper, queryClient } = setup({ findEvery });
    const { result } = renderHook(() => useProjectsSnapshot(), { wrapper });

    expect(result.current()).toBeUndefined();

    const rows = [project('p-1')];
    queryClient.setQueryData(projectsKeys.list(), walkOf(rows));
    expect(result.current()).toBe(rows);
    expect(findEvery).not.toHaveBeenCalled();
  });
});

describe('project writes', () => {
  /** What a screen passes a write hook: its own step once the write settled. */
  interface WriteOptions {
    onSuccess: () => void;
  }
  const cases = [
    {
      name: 'create',
      method: 'create',
      useWrite: (options: WriteOptions) => {
        const { mutateAsync } = useCreateProject(options);
        return () => mutateAsync({ name: 'Web', repositories: [] });
      },
      called: [{ name: 'Web', repositories: [] }],
    },
    {
      name: 'update',
      method: 'update',
      useWrite: (options: WriteOptions) => {
        const { mutateAsync } = useUpdateProject(options);
        return () => mutateAsync({ id: 'p-1', input: { name: 'Renamed' } });
      },
      called: ['p-1', { name: 'Renamed' }],
    },
    {
      name: 'archive',
      method: 'archive',
      useWrite: (options: WriteOptions) => {
        const { mutateAsync } = useArchiveProject(options);
        return () => mutateAsync('p-1');
      },
      called: ['p-1'],
    },
  ] as const;

  for (const { name, method, useWrite, called } of cases) {
    it(`${name} calls the repository, leaves the list stale, then runs the caller's onSuccess`, async () => {
      const service = { [method]: vi.fn().mockResolvedValue(project('p-1')) };
      const { wrapper, queryClient } = setup(service);
      queryClient.setQueryData(projectsKeys.list(), walkOf([project('p-1')]));
      let staleWhenCalled: boolean | undefined;
      const onSuccess = vi.fn(() => {
        staleWhenCalled = queryClient.getQueryState(projectsKeys.list())?.isInvalidated;
      });
      const { result } = renderHook(() => useWrite({ onSuccess }), { wrapper });

      await act(async () => {
        await result.current();
      });

      expect(service[method]).toHaveBeenCalledWith(...called);
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(staleWhenCalled).toBe(true);
    });
  }

  it('leaves the list alone when the write fails', async () => {
    const { wrapper, queryClient } = setup({ archive: vi.fn().mockRejectedValue(new Error('no')) });
    queryClient.setQueryData(projectsKeys.list(), walkOf([project('p-1')]));
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useArchiveProject({ onSuccess }), { wrapper });

    await act(() => result.current.mutateAsync('p-1').catch(() => undefined));

    expect(onSuccess).not.toHaveBeenCalled();
    expect(queryClient.getQueryState(projectsKeys.list())?.isInvalidated).toBe(false);
  });
});
