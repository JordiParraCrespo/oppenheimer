import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useScopeProject } from '../hooks/use-scope-project';

/**
 * Plan's project pill searches the whole workspace on the API, so it can pick
 * a project the walk of every project never reached (past a thousand, or
 * past a page that failed). The view narrows by the ids its address's slugs
 * name: a regression resolved them in that walk only, and such a pick
 * narrowed the board and the calendar to nothing, hiding the project's tasks.
 */

const address = vi.hoisted(() => ({ project: '' }));

vi.mock('@tanstack/react-router', () => ({
  useRouterState: ({ select }: { select: (state: unknown) => unknown }) =>
    select({ location: { search: { project: address.project } } }),
}));

const row = (id: string, slug: string, isUnassigned = false) => ({
  id,
  slug,
  name: slug,
  isUnassigned,
});

function setup(bySlug: ReturnType<typeof row>[]) {
  const projects = {
    findEvery: vi.fn().mockResolvedValue({
      items: [row('p-near', 'near'), row('p-none', 'unassigned-1a2b3c4d', true)],
      stoppedShort: new Error('stopped at a thousand'),
    }),
    findPage: vi.fn(async ({ slugs }: { slugs: string[] }) => {
      const items = bySlug.filter(
        (project) =>
          slugs.includes(project.slug) || (project.isUnassigned && slugs.includes('unassigned')),
      );
      return { items, total: items.length, next: null };
    }),
  };
  const app = { container: { get: () => projects } } as unknown as OppenheimerApp;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper, projects };
}

describe('useScopeProject', () => {
  it('narrows to a picked project past the walk of every project', async () => {
    address.project = 'far,unassigned,gone';
    const { wrapper, projects } = setup([
      row('p-far', 'far'),
      row('p-none', 'unassigned-1a2b3c4d', true),
    ]);
    const { result } = renderHook(() => useScopeProject(), { wrapper });

    await waitFor(() => expect(result.current.projectIds).toEqual(['p-far', 'p-none']));
    expect(projects.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ slugs: ['far', 'gone', 'unassigned'] }),
    );
  });

  it('narrows to nothing when no project holds the slugs', async () => {
    address.project = 'gone';
    const { wrapper, projects } = setup([]);
    const { result } = renderHook(() => useScopeProject(), { wrapper });

    await waitFor(() => expect(projects.findPage).toHaveBeenCalled());
    await waitFor(() => expect(result.current.projectIds).toEqual([]));
    expect(result.current.slugs).toEqual(['gone']);
  });
});
