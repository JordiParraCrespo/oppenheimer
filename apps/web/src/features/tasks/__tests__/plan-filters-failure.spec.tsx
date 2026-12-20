import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlanFilters } from '../sections/plan-filters';

/**
 * A Plan view narrowed by project asks the API for the picked slugs' ids, and
 * narrows its tasks by them. When that read fails, the view has no ids and
 * draws no tasks: a regression drew that as an empty board, with nothing to
 * say the read failed nor a way to ask again.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  useRouterState: ({ select }: { select: (state: unknown) => unknown }) =>
    select({ location: { search: { project: 'far' } } }),
}));

const api = vi.hoisted(() => ({
  refetch: vi.fn(),
  failure: new Error('network down'),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => {
  const failed = { data: undefined, isError: true, error: api.failure, refetch: api.refetch };
  const picker = {
    items: [],
    query: '',
    search: () => {},
    loading: false,
    more: 0,
    failed: false,
    retry: () => {},
  };
  const none = { data: undefined, isError: false, error: null };
  return {
    useProjects: () => ({ data: [] }),
    useProjectsBySlugs: () => failed,
    useProjectPicker: () => picker,
    useTaskBreakdown: () => none,
    useMilestonePicker: () => picker,
    useMilestone: () => none,
  };
});

afterEach(cleanup);

describe('PlanFilters when the picked projects cannot be read', () => {
  it('says so and asks again on Retry', () => {
    render(<PlanFilters view="board" />);

    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(api.refetch).toHaveBeenCalled();
  });
});
