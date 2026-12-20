import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RunsFacets } from '../sections/runs-facets';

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
  refetchProjects: vi.fn(),
  picked: null as string | null,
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
  useProjects: () => ({ data: undefined, isError: true, refetch: reads.refetchProjects }),
}));

vi.mock('@oppenheimer/frontend-web', () => ({ useLocale: () => 'en' }));

vi.mock('../hooks/use-runs-filters', () => ({
  useRunsFilters: () => ({
    state: { automation: reads.picked, project: null },
    setAutomation: vi.fn(),
    setProject: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  reads.picked = null;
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
    expect(reads.refetchProjects).toHaveBeenCalledOnce();
  });

  it('name a picked automation whose read failed as not loaded, not "…"', () => {
    reads.picked = '0b6f4f0e-6a8f-4f3e-9a0d-2f1c3b4a5d6e';
    render(<RunsFacets />);

    expect(screen.getByText('automations.runs.automationUnread')).toBeTruthy();
    expect(screen.queryByText('…')).toBeNull();
  });
});
