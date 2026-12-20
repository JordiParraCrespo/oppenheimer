import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import type { MilestoneEntity } from '../../modules/tasks/task.entity';
import {
  useMilestone,
  useMilestoneOptions,
  useMilestones,
  useMilestonesStoppedShort,
} from '../milestones.queries';
import { fakeKernel } from './fake-kernel';

/**
 * The milestones are read a page at a time: the board and the timeline look
 * one up in a bounded walk and must say when it stopped short; a picker asks
 * the API for the matches of what was typed and names its pick by id, never
 * from a page that may not hold it.
 */

class Milestone {
  constructor(
    public readonly id: string,
    public readonly name: string,
  ) {}
}
const milestone = (id: string, name = id) => new Milestone(id, name) as unknown as MilestoneEntity;

function setup(service: Record<string, unknown>) {
  const app = fakeKernel({ [TOKENS.TasksRepository]: service });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper };
}

describe('the milestones walk', () => {
  it('lists what it read and says why it stopped short, instead of passing a part for the whole', async () => {
    const short = new Error('Not every milestone could be loaded');
    const findEveryMilestone = vi
      .fn()
      .mockResolvedValue({ items: [milestone('m-1')], stoppedShort: short });
    const { wrapper } = setup({ findEveryMilestone });
    const { result } = renderHook(
      () => ({ rows: useMilestones(), short: useMilestonesStoppedShort() }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.rows.data).toHaveLength(1));
    expect(result.current.short).toBe(short);
    expect(findEveryMilestone).toHaveBeenCalledTimes(1);
  });
});

describe('useMilestoneOptions', () => {
  it('asks the API for the first matches within the projects, wildcards and all', async () => {
    const findMilestonePage = vi
      .fn()
      .mockResolvedValue({ items: [milestone('m-1')], total: 42, next: 'c' });
    const { wrapper } = setup({ findMilestonePage });
    const search = { projectIds: ['p-1', 'p-2'], term: '100%_😀' };
    const { result } = renderHook(() => useMilestoneOptions(search), { wrapper });

    await waitFor(() => expect(result.current.data?.total).toBe(42));
    expect(findMilestonePage).toHaveBeenCalledWith({
      projectIds: ['p-1', 'p-2'],
      q: '100%_😀',
      limit: 20,
    });
  });

  it('says the read failed instead of drawing no milestones', async () => {
    const { wrapper } = setup({
      findMilestonePage: vi.fn().mockRejectedValue(new Error('down')),
    });
    const { result } = renderHook(() => useMilestoneOptions(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

describe('useMilestone', () => {
  it('reads a pick no page holds by its id', async () => {
    const findMilestone = vi.fn().mockResolvedValue(milestone('m-9', 'Far down'));
    const { wrapper } = setup({ findMilestone });
    const { result } = renderHook(() => useMilestone('m-9'), { wrapper });

    await waitFor(() => expect(result.current.data?.name).toBe('Far down'));
    expect(findMilestone).toHaveBeenCalledWith('m-9');
  });

  it('names a pick a page already read without waiting on its own read', async () => {
    const findMilestonePage = vi
      .fn()
      .mockResolvedValue({ items: [milestone('m-1', 'Beta')], total: 1, next: null });
    const findMilestone = vi.fn(() => new Promise<never>(() => undefined));
    const { wrapper } = setup({ findMilestonePage, findMilestone });
    const { result } = renderHook(
      () => ({ options: useMilestoneOptions(), picked: useMilestone('m-1') }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.picked.data?.name).toBe('Beta'));
  });

  it('asks nothing while no milestone is picked', () => {
    const findMilestone = vi.fn();
    const { wrapper } = setup({ findMilestone });
    renderHook(() => useMilestone(undefined), { wrapper });

    expect(findMilestone).not.toHaveBeenCalled();
  });
});
