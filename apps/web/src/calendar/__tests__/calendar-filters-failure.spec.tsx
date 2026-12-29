import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarFilters } from '../screens/calendar/calendar-filters';

/**
 * The calendar narrowed by project asks the API for the picked slugs' ids and
 * narrows its tasks and runs by them. When that read fails it has no ids and
 * draws nothing: a regression said so only when the walk of every project
 * failed, so this failure drew as an empty calendar with no way to ask again.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@tanstack/react-router', () => {
  const search = { project: 'far' as string | undefined, off: undefined, status: undefined };
  return {
    getRouteApi: () => ({
      useSearch: (options?: { select?: (value: typeof search) => unknown }) =>
        options?.select ? options.select(search) : search,
      useNavigate: () => vi.fn(),
    }),
  };
});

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
  const walk = { data: [], error: null };
  return {
    useProjects: () => walk,
    useProjectsBySlugs: () => failed,
    useProjectPicker: () => picker,
  };
});

afterEach(cleanup);

describe('CalendarFilters when the picked projects cannot be read', () => {
  it('says so and asks again on Retry', () => {
    render(<CalendarFilters />);

    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(api.refetch).toHaveBeenCalled();
  });
});
