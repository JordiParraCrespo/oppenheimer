import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArtifactsScreen } from '../screens/artifacts/artifacts';
import type { ArtifactsSearch } from '../screens/artifacts/lib/artifacts-search';

/**
 * Artifacts read again after they were drawn: a refresh that fails says so
 * above whatever was last read, cards or none. What breaks this: the empty
 * gallery returned before the alert, so a list that could not be read again
 * still said there are no artifacts, as if it had just been checked.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const route = vi.hoisted(() => ({ search: {} as ArtifactsSearch }));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children?: React.ReactNode }) => <a href="/">{children}</a>,
  getRouteApi: () => ({ useSearch: () => route.search, useNavigate: () => vi.fn() }),
}));

const findAll = vi.fn<() => Promise<ArtifactSummary[]>>();

/** A failure the server answered, so the alert says the section's own sentence. */
const refused = Object.assign(new Error('failed'), { status: 500 });

const kernel = {
  errors: { capture: () => {} },
  container: {
    get: (token: symbol) =>
      token.description === 'ArtifactsRepository'
        ? { findAll }
        : { findEvery: async () => ({ items: [], stoppedShort: null }) },
  },
} as unknown as OppenheimerApp;

const page: ArtifactSummary = {
  id: 'a-1',
  botId: null,
  title: 'Release notes',
  format: 'html',
  length: 10,
  shareSlug: null,
  sharedAt: null,
  createdAt: new Date('2026-12-01T09:00:00Z'),
  updatedAt: new Date('2026-12-01T09:00:00Z'),
};

const FAILED = 'artifacts.list.failed';

function draw() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OppenheimerProvider app={kernel}>
        <ArtifactsScreen />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  return () => act(() => client.refetchQueries());
}

beforeEach(() => {
  route.search = {};
  findAll.mockReset();
});
afterEach(cleanup);

describe('Artifacts when a refresh fails', () => {
  it.each([
    ['no artifacts', [], {}, 'artifacts.list.emptyTitle'],
    ['none the filters let through', [page], { q: 'nothing' }, 'artifacts.filters.noMatchTitle'],
    ['cards', [page], {}, 'Release notes'],
  ])(
    'says so over %s, keeps them, and clears once a refresh answers',
    async (_, rows, search, kept) => {
      route.search = search;
      findAll.mockResolvedValue(rows);
      const refresh = draw();
      expect(await screen.findByText(kept)).toBeTruthy();
      expect(screen.queryByText(FAILED)).toBeNull();

      findAll.mockRejectedValue(refused);
      await refresh();
      expect(await screen.findByText(FAILED)).toBeTruthy();
      expect(screen.getByText(kept)).toBeTruthy();

      findAll.mockResolvedValue(rows);
      await refresh();
      await waitFor(() => expect(screen.queryByText(FAILED)).toBeNull());
      expect(screen.getByText(kept)).toBeTruthy();
    },
  );

  it('leaves a first failure to the screen, with Try again and no empty gallery', async () => {
    findAll.mockRejectedValue(refused);
    draw();
    expect(await screen.findByText(FAILED)).toBeTruthy();
    expect(screen.queryByText('artifacts.list.emptyTitle')).toBeNull();

    findAll.mockResolvedValue([]);
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(await screen.findByText('artifacts.list.emptyTitle')).toBeTruthy();
    expect(screen.queryByText(FAILED)).toBeNull();
  });
});
