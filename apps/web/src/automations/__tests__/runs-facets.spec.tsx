import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RunsFacets } from '../tables/runs-table/runs-facets';

/**
 * The Runs tab's Automation and Project pickers read their options apart
 * from the runs, so a read that fails is theirs to say. What breaks this: a
 * failed read drawn as a picker with only "All", which reads as a workspace
 * with no automations, and a picked automation whose read failed labelled
 * "…" for good.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const reads = vi.hoisted(() => ({
  refetchOptions: vi.fn(),
  retryProjects: vi.fn(),
  searchProjects: vi.fn(),
  picked: null as string | null,
  pickedProject: null as string | null,
  projectsFailed: true,
  /** The read by id of the picked project fails. */
  pickedProjectFails: false,
  refetchPicked: vi.fn(),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useAutomationOptions: () => ({
    data: undefined,
    isPending: false,
    isError: true,
    refetch: reads.refetchOptions,
  }),
  useAutomation: (id: string | undefined) => ({
    data: undefined,
    isError: id !== undefined,
  }),
  useProjectPicker: () => ({
    search: reads.searchProjects,
    items: reads.projectsFailed ? [] : [{ id: 'p-1', name: 'Website', isUnassigned: false }],
    more: reads.projectsFailed ? 0 : 41,
    loading: false,
    failed: reads.projectsFailed ? new Error('down') : null,
    retry: reads.retryProjects,
  }),
  // A pick off the first page is read by its id, and named from that read.
  useProject: (id: string | undefined) =>
    reads.pickedProjectFails
      ? { data: undefined, isError: true, refetch: reads.refetchPicked }
      : { data: id ? { id, name: 'Far down the list' } : undefined, isError: false },
}));

vi.mock('@oppenheimer/frontend-web', () => ({ useLocale: () => 'en' }));

vi.mock('../tables/runs-table/hooks/use-runs-filters', () => ({
  useRunsFilters: () => ({
    state: { automation: reads.picked, project: reads.pickedProject },
    setAutomation: vi.fn(),
    setProject: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  reads.picked = null;
  reads.pickedProject = null;
  reads.projectsFailed = true;
  reads.pickedProjectFails = false;
  vi.clearAllMocks();
});

describe('the Runs tab pickers', () => {
  it('say the automations could not be read, with Try again, instead of only All', () => {
    render(<RunsFacets />);
    fireEvent.click(screen.getByText('automations.runs.allAutomations'));

    expect(screen.getByText('automations.runs.automationsFailed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(reads.refetchOptions).toHaveBeenCalledOnce();
  });

  it('say the projects could not be read, with Try again', () => {
    render(<RunsFacets />);
    fireEvent.click(screen.getByText('automations.runs.allProjects'));

    expect(screen.getByText('automations.runs.projectsFailed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(reads.retryProjects).toHaveBeenCalledOnce();
  });

  it('hand what is typed to the API search and say how many projects it left out', () => {
    reads.projectsFailed = false;
    render(<RunsFacets />);
    fireEvent.click(screen.getByText('automations.runs.allProjects'));
    fireEvent.change(screen.getByLabelText('common.search.projects'), {
      target: { value: '50%_off' },
    });

    expect(reads.searchProjects).toHaveBeenCalledWith('50%_off');
    expect(screen.getByText('Website')).toBeTruthy();
    expect(screen.getByText('common.projectPicker.more')).toBeTruthy();
  });

  it('name a picked project the first page does not hold from its own read', () => {
    reads.projectsFailed = false;
    reads.pickedProject = '7c1f0a52-1d3e-4b55-9a8e-6d2f3c4b5a6e';
    render(<RunsFacets />);

    expect(screen.getByText('Far down the list')).toBeTruthy();
  });

  it('name a picked automation whose read failed as not loaded, not "…"', () => {
    reads.picked = '0b6f4f0e-6a8f-4f3e-9a0d-2f1c3b4a5d6e';
    render(<RunsFacets />);

    expect(screen.getByText('automations.runs.automationUnread')).toBeTruthy();
    expect(screen.queryByText('…')).toBeNull();
  });

  it('ask again for a picked project whose read failed, from its picker', () => {
    // A regression named it as not loaded with no way to read it again.
    reads.projectsFailed = false;
    reads.pickedProjectFails = true;
    reads.pickedProject = '7c1f0a52-1d3e-4b55-9a8e-6d2f3c4b5a6e';
    render(<RunsFacets />);
    fireEvent.click(screen.getByText('common.projectPicker.unread'));

    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(reads.refetchPicked).toHaveBeenCalledOnce();
  });
});
