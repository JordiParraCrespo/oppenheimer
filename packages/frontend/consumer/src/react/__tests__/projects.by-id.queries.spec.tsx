import { AppError } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { ProjectEntity } from '../../modules/projects/project.entity';
import { projectEntity as project } from '../../testing';
import {
  useProjectGoneSnapshot,
  useProjects,
  useProjectsBySlugs,
  useSuspenseProjectOrGone,
} from '../projects.queries';
import { useSuspenseSessionsSidebar } from '../sessions.queries';
import {
  useSuspenseAddToDay,
  useSuspenseMilestonesTimeline,
  useSuspenseProjectOverview,
} from '../tasks.queries';
import { fakeKernel } from './fake-kernel';

/**
 * The walk of every project stops at a thousand, or at a page that failed, so
 * not finding a project in it says nothing about one past it. What decides a
 * project is gone is a walk that answered whole, or the API's 404 for it.
 */

/** Set by a case whose workspace walk of the milestones stopped before its last page. */
let milestonesShort: Error | null = null;

function setup(
  projects: Record<string, unknown>,
  milestones: unknown[] = [],
  listed: unknown[] = [],
  walked: unknown[] = [],
  /** A project's own milestones, read on the API by its id; else the workspace's walk answers. */
  projectMilestones?: unknown[],
) {
  const tasks = {
    findEvery: vi.fn().mockResolvedValue({ tasks: walked, stoppedShort: null }),
    findEveryMilestone: vi.fn(async (filter?: { projectId?: string }) =>
      filter?.projectId && projectMilestones
        ? { items: projectMilestones, stoppedShort: null }
        : { items: milestones, stoppedShort: milestonesShort },
    ),
    findBreakdown: vi.fn().mockResolvedValue({ byProject: {} }),
  };
  const sessions = { findAll: vi.fn().mockResolvedValue(listed) };
  const app = fakeKernel({
    [TOKENS.ProjectsRepository]: projects,
    [TOKENS.TasksRepository]: tasks,
    [TOKENS.SessionsService]: sessions,
    [TOKENS.HostsRepository]: { findAll: vi.fn().mockResolvedValue([]) },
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
  return { wrapper, tasks };
}

describe('whether a project is gone', () => {
  it('knows nothing of a project past a walk that stopped short', async () => {
    const { wrapper } = setup({
      findEvery: vi.fn().mockResolvedValue({
        items: [project('p-1')],
        stoppedShort: new Error('stopped at a thousand'),
      }),
    });
    const { result } = renderHook(() => ({ walk: useProjects(), gone: useProjectGoneSnapshot() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.walk.data).toBeDefined());

    expect(result.current.gone('p-far')).toBe(false);
  });

  it('is gone when the walk answered whole and does not hold it', async () => {
    const { wrapper } = setup({
      findEvery: vi.fn().mockResolvedValue({ items: [project('p-1')], stoppedShort: null }),
    });
    const { result } = renderHook(() => ({ walk: useProjects(), gone: useProjectGoneSnapshot() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.walk.data).toBeDefined());

    expect(result.current.gone('p-far')).toBe(true);
    expect(result.current.gone('p-1')).toBe(false);
  });
});

describe("a project's page", () => {
  it('reads the project by its id, and says it is gone only on the API’s 404', async () => {
    const findById = vi.fn(async (id: string) => {
      if (id === 'p-far') return project('p-far');
      throw new AppError({ code: 'PROJECTS_001', message: 'gone' }, { status: 404 });
    });
    const { wrapper } = setup({ findById, findEvery: vi.fn() });

    const far = renderHook(() => useSuspenseProjectOverview('p-far'), { wrapper });
    await waitFor(() => expect(far.result.current?.project?.id).toBe('p-far'));

    const gone = renderHook(() => useSuspenseProjectOverview('p-gone'), { wrapper });
    await waitFor(() => expect(gone.result.current).not.toBeNull());
    expect(gone.result.current.project).toBeNull();
  });
  /**
   * The workspace's walk of the milestones stops at a thousand: a regression
   * filtered it by the project, so a project whose milestones were past it
   * said it had none, with nothing to say the walk stopped short.
   */
  it('reads its milestones on the API by the project, not from the workspace walk', async () => {
    milestonesShort = new Error('stopped at a thousand');
    try {
      const { wrapper } = setup(
        { findById: vi.fn(async () => project('p-far')), findEvery: vi.fn() },
        [],
        [],
        [],
        [{ id: 'm-far', projectId: 'p-far' }],
      );
      const { result } = renderHook(() => useSuspenseProjectOverview('p-far'), { wrapper });

      await waitFor(() =>
        expect(result.current?.milestones.map((row) => row.id)).toEqual(['m-far']),
      );
      expect(result.current.stoppedShort).toBeNull();
    } finally {
      milestonesShort = null;
    }
  });
});

describe('the projects an address picks by slug', () => {
  const at = new Date('2026-10-01T09:00:00Z');
  const slugged = (id: string, slug: string) =>
    new ProjectEntity(id, slug, slug, false, null, null, [], at, at);

  it('reads them from the API, the walk answering meanwhile only when it read every page', async () => {
    let answer: (page: unknown) => void = () => {};
    const findPage = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { wrapper } = setup({
      findEvery: vi.fn().mockResolvedValue({ items: [slugged('p-1', 'web')], stoppedShort: null }),
      findPage,
    });
    const walk = renderHook(() => useProjects(), { wrapper });
    await waitFor(() => expect(walk.result.current.data).toBeDefined());

    const { result } = renderHook(() => useProjectsBySlugs(['web', 'far', 'web']), { wrapper });
    // A whole walk does not hold `far`, so it answers what it knows at once.
    expect(result.current.data?.map((row) => row.id)).toEqual(['p-1']);
    expect(findPage).toHaveBeenCalledWith({ slugs: ['far', 'web'], limit: 3 });

    answer({ items: [slugged('p-9', 'far'), slugged('p-1', 'web')], total: 2, next: null });
    await waitFor(() => expect(result.current.data?.map((row) => row.id)).toEqual(['p-9', 'p-1']));
  });

  it('waits for the API when a walk that stopped short lacks a slug, and asks nothing for none', async () => {
    const findPage = vi.fn(() => new Promise(() => {}));
    const { wrapper } = setup({
      findEvery: vi.fn().mockResolvedValue({
        items: [slugged('p-1', 'web')],
        stoppedShort: new Error('stopped at a thousand'),
      }),
      findPage,
    });
    const walk = renderHook(() => useProjects(), { wrapper });
    await waitFor(() => expect(walk.result.current.data).toBeDefined());

    const far = renderHook(() => useProjectsBySlugs(['web', 'far']), { wrapper });
    expect(far.result.current.data).toBeUndefined();
    renderHook(() => useProjectsBySlugs([]), { wrapper });
    expect(findPage).toHaveBeenCalledTimes(1);
  });
});

describe('a project a link opens, under Suspense', () => {
  it('renders one the walk wrote at once, reads one past it, and is null on a 404', async () => {
    const findById = vi.fn(async (id: string) => {
      if (id === 'p-far') return project('p-far');
      throw new AppError({ code: 'PROJECTS_001', message: 'gone' }, { status: 404 });
    });
    const { wrapper } = setup({
      findEvery: vi.fn().mockResolvedValue({ items: [project('p-1')], stoppedShort: null }),
      findById,
    });
    const walk = renderHook(() => useProjects(), { wrapper });
    await waitFor(() => expect(walk.result.current.data).toBeDefined());

    const near = renderHook(() => useSuspenseProjectOrGone('p-1'), { wrapper });
    expect(near.result.current.data?.id).toBe('p-1');
    const far = renderHook(() => useSuspenseProjectOrGone('p-far'), { wrapper });
    await waitFor(() => expect(far.result.current?.data?.id).toBe('p-far'));
    const gone = renderHook(() => useSuspenseProjectOrGone('p-gone'), { wrapper });
    await waitFor(() => expect(gone.result.current).not.toBeNull());
    expect(gone.result.current.data).toBeNull();
  });
});

/**
 * The milestones timeline draws a row per project that has a milestone. A
 * milestone's project can be past the walk of the projects (past a thousand,
 * or a later page failed): a regression drew rows from the walk alone, so its
 * milestones vanished, and said nothing of the walk stopping short.
 */
describe('the milestones timeline', () => {
  it('reads a milestone’s project past the walk by id, and says the walk stopped short', async () => {
    const short = new Error('stopped at a thousand');
    const findByIds = vi.fn().mockResolvedValue([project('p-far')]);
    const { wrapper } = setup(
      {
        findEvery: vi.fn().mockResolvedValue({ items: [project('p-1')], stoppedShort: short }),
        findByIds,
      },
      [
        { id: 'm-1', projectId: 'p-1' },
        { id: 'm-far', projectId: 'p-far' },
        { id: 'm-far-2', projectId: 'p-far' },
      ],
    );
    const { result } = renderHook(() => useSuspenseMilestonesTimeline(), { wrapper });

    await waitFor(() =>
      expect(result.current?.projects.map((row) => row.id)).toEqual(['p-1', 'p-far']),
    );
    expect(findByIds).toHaveBeenCalledWith(['p-far']);
    expect(result.current.stoppedShort).toBe(short);
  });

  it('says when a project past the walk failed to load, and asks again on retry', async () => {
    // A regression left its milestones off the timeline with no way to ask again.
    const findByIds = vi
      .fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValue([project('p-far')]);
    const { wrapper } = setup(
      {
        findEvery: vi.fn().mockResolvedValue({ items: [project('p-1')], stoppedShort: null }),
        findByIds,
      },
      [{ id: 'm-far', projectId: 'p-far' }],
    );
    const { result } = renderHook(() => useSuspenseMilestonesTimeline(), { wrapper });

    await waitFor(() => expect(result.current?.error?.message).toBe('network down'));
    act(() => result.current.retry());
    await waitFor(() =>
      expect(result.current?.projects.map((row) => row.id)).toEqual(['p-1', 'p-far']),
    );
  });

  it('asks nothing by id when the walk holds every milestone’s project', async () => {
    const findByIds = vi.fn();
    const { wrapper } = setup(
      {
        findEvery: vi.fn().mockResolvedValue({ items: [project('p-1')], stoppedShort: null }),
        findByIds,
      },
      [{ id: 'm-1', projectId: 'p-1' }],
    );
    const { result } = renderHook(() => useSuspenseMilestonesTimeline(), { wrapper });

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current.projects.map((row) => row.id)).toEqual(['p-1']);
    expect(findByIds).not.toHaveBeenCalled();
    expect(result.current.stoppedShort).toBeNull();
  });
});

/**
 * The sessions sidebar groups the sessions by project. A session filed under a
 * project past the walk of the projects (picked on New session through the
 * search) lost its group and fell under no header: its project is read by id.
 */
describe('the sessions sidebar', () => {
  it('reads the project of a session past the walk by id', async () => {
    const findByIds = vi.fn().mockResolvedValue([project('p-far')]);
    const { wrapper } = setup(
      {
        findEvery: vi.fn().mockResolvedValue({ items: [project('p-1')], stoppedShort: null }),
        findByIds,
      },
      [],
      [
        { id: 's-1', projectId: 'p-1' },
        { id: 's-far', projectId: 'p-far' },
      ],
    );
    const { result } = renderHook(() => useSuspenseSessionsSidebar(), { wrapper });

    await waitFor(() =>
      expect(result.current?.projects.map((row) => row.id)).toEqual(['p-1', 'p-far']),
    );
    expect(findByIds).toHaveBeenCalledWith(['p-far']);
  });
});

/**
 * Add tasks' Project facet offers the projects of the open tasks. A task's
 * project can be past the walk of the projects: a regression offered the
 * walk's alone, so such a task could not be narrowed to by its project.
 */
describe('Add tasks', () => {
  // Breaks if a column is left out (a task in review could not be put on a
  // day), or a finished task is offered.
  it('offers from every open column', async () => {
    const { wrapper, tasks } = setup({
      findEvery: vi.fn().mockResolvedValue({ items: [], stoppedShort: null }),
    });
    const { result } = renderHook(() => useSuspenseAddToDay('2026-12-20', '2026-12-20'), {
      wrapper,
    });

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(tasks.findEvery).toHaveBeenCalledWith({ statuses: ['todo', 'doing', 'review'] });
  });

  it('reads an open task’s project past the walk by id', async () => {
    const findByIds = vi.fn().mockResolvedValue([project('p-far')]);
    const { wrapper } = setup(
      {
        findEvery: vi.fn().mockResolvedValue({
          items: [project('p-1')],
          stoppedShort: new Error('stopped at a thousand'),
        }),
        findByIds,
      },
      [],
      [],
      [
        { id: 't-1', projectId: 'p-1' },
        { id: 't-far', projectId: 'p-far' },
      ],
    );
    const { result } = renderHook(() => useSuspenseAddToDay('2026-12-20', '2026-12-20'), {
      wrapper,
    });

    await waitFor(() =>
      expect(result.current?.projects.map((row) => row.id)).toEqual(['p-1', 'p-far']),
    );
    expect(findByIds).toHaveBeenCalledWith(['p-far']);
  });
});
