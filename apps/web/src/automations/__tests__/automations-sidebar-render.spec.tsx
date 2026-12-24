import type { AutomationEntity, ProjectEntity } from '@oppenheimer/frontend-consumer';
import { shareEntities } from '@oppenheimer/frontend-core/react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsoleDialogProvider } from '@/lib/console';
import { AutomationsSidebar } from '../automations-sidebar/automations-sidebar';

/**
 * The automations sidebar's render budget, one assertion per clock: the
 * automations query (a refetch on focus and after every write), the route
 * (which automation is selected), the minute its ages move by, and the search
 * box. And the list is the API's pages: what it has not read yet is said, and
 * read on Load more.
 *
 * The rows are counted at `RoutineItem`, the design system's row.
 */

vi.mock('react-i18next', () => ({
  // `t` echoes its key and its values, so an age that moves changes the text.
  useTranslation: () => ({
    t: (key: string, options?: object) => (options ? `${key}:${JSON.stringify(options)}` : key),
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const renders = vi.hoisted(() => new Map<string, number>());

/** What the sidebar reads, from one store the test drives. */
const world = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let state = {
    automations: [] as unknown[],
    pathname: '/automations',
    now: 0,
    // Past the rows read: how many the API holds in all, 0 for "just these".
    total: 0,
  };
  return {
    get: () => state,
    set(patch: Partial<typeof state>) {
      state = { ...state, ...patch };
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock('@oppenheimer/design-system-web', async (original) => ({
  ...(await original<typeof import('@oppenheimer/design-system-web')>()),
  RoutineItem: ({ name, meta, active }: { name: string; meta?: string; active?: boolean }) => {
    renders.set(name, (renders.get(name) ?? 0) + 1);
    return (
      <div data-active={active ? '' : undefined}>
        {name} {meta}
      </div>
    );
  },
  useNow: () => useSyncExternalStore(world.subscribe, () => world.get().now),
}));

const PROJECTS = [
  { id: 'project-1', name: 'Web', isUnassigned: false },
  { id: 'project-2', name: 'Docs', isUnassigned: false },
] as ProjectEntity[];

const loadMore = vi.hoisted(() => vi.fn());

/**
 * The projects read by id past the walk. Every automation's project is in the
 * walk, so nothing is read by id, and the answer is one object.
 */
const far = vi.hoisted(() => {
  const none = {
    data: [] as unknown[] | undefined,
    isError: false,
    error: null as Error | null,
    refetch: (() => {}) as () => unknown,
  };
  return { none, read: none, refetch: vi.fn() };
});

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  // The API's search: a name that holds the settled text.
  useSuspenseAutomationFeed: (q: string) => {
    const automations = useSyncExternalStore(world.subscribe, () => world.get().automations);
    const total = useSyncExternalStore(world.subscribe, () => world.get().total);
    const rows = (automations as AutomationEntity[]).filter((row) => row.name.includes(q));
    return {
      rows,
      total: Math.max(total, rows.length),
      owners: 1,
      hasMore: total > rows.length,
      loadMore,
      loadingMore: false,
      moreError: null,
      error: null,
    };
  },
  // Every project was read: nothing to say about the walk.
  useProjectsStoppedShort: () => null,
  useSuspenseProjects: () => ({ data: PROJECTS }),
  // Every automation's project is in the walk: nothing is read by id, and the answer is one object.
  useProjectsByIds: () => far.read,
}));

vi.mock('@tanstack/react-router', () => ({
  Link: () => null,
  useMatchRoute: () => () => false,
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => unknown;
  }) =>
    useSyncExternalStore(world.subscribe, () =>
      select({ location: { pathname: world.get().pathname } }),
    ),
}));

vi.mock('../components/trigger-glyph', () => ({ TriggerGlyph: () => null }));

const MINUTE = 60_000;
const START = Date.parse('2026-09-26T10:00:00Z');

function automation(id: string): AutomationEntity {
  return {
    id,
    name: id,
    projectId: 'project-1',
    isScheduled: true,
    isRunning: false,
    isPaused: false,
    nextRunAt: new Date(START + 5 * MINUTE),
    lastRuns: [],
  } as unknown as AutomationEntity;
}

const ROWS = ['alpha', 'bravo', 'charlie', 'delta'].map(automation);

function rendered(): string[] {
  const names = [...renders.keys()]
    .filter((name) => name !== 'automations.sidebar.all' && (renders.get(name) ?? 0) > 0)
    .sort();
  renders.clear();
  return names;
}

beforeEach(() => {
  world.set({ automations: ROWS, pathname: '/automations/alpha', now: START, total: 0 });
  loadMore.mockClear();
  render(
    <ConsoleDialogProvider>
      <AutomationsSidebar />
    </ConsoleDialogProvider>,
  );
  rendered();
});

afterEach(() => {
  cleanup();
  far.read = far.none;
});

describe('AutomationsSidebar', () => {
  it('lists only the projects that have an automation', () => {
    expect(screen.getByText('Web')).toBeTruthy();
    expect(screen.queryByText('Docs')).toBeNull();
  });

  it('counts every automation the API holds, says how many are not read yet, and reads them on Load more', () => {
    act(() => world.set({ total: 10 }));

    // All is the API's total, not the four rows read.
    expect(screen.getByText(/automations\.sidebar\.all 10/)).toBeTruthy();
    const more = screen.getByRole('button', { name: /automations\.sidebar\.loadMore.*"count":6/ });
    fireEvent.click(more);
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it('draws no Load more once every automation is read', () => {
    expect(screen.queryByRole('button', { name: /automations\.sidebar\.loadMore/ })).toBeNull();
  });

  it('renders no row when a refetch returns the same automations', () => {
    const fresh = ROWS.map((row) => automation(row.id));
    act(() => world.set({ automations: shareEntities(world.get().automations, fresh) }));
    expect(rendered()).toEqual([]);
  });

  it('renders only the two rows whose selection moved on a navigation', () => {
    act(() => world.set({ pathname: '/automations/charlie' }));
    expect(rendered()).toEqual(['alpha', 'charlie']);
  });

  it("renders only the selected row on a navigation inside that automation's runs", () => {
    act(() => world.set({ pathname: '/automations/alpha/sessions/session-1' }));
    expect(rendered()).toEqual(['alpha']);
  });

  it('renders no row on a navigation between pages that select none', () => {
    act(() => world.set({ pathname: '/automations/runs' }));
    rendered();
    act(() => world.set({ pathname: '/automations' }));
    expect(rendered()).toEqual([]);
  });

  it('moves every age when the minute ticks', () => {
    const before = document.body.textContent;
    act(() => world.set({ now: START + MINUTE }));
    expect(rendered()).toEqual(['alpha', 'bravo', 'charlie', 'delta']);
    expect(document.body.textContent).not.toBe(before);
  });

  it('renders no row while typing, and the matching row once when typing settles', () => {
    vi.useFakeTimers();
    try {
      const search = screen.getByRole('textbox', { name: 'automations.sidebar.search' });
      for (const draft of ['b', 'br', 'bra']) {
        act(() => {
          fireEvent.change(search, { target: { value: draft } });
          vi.advanceTimersByTime(50);
        });
      }
      expect(rendered()).toEqual([]);

      act(() => vi.advanceTimersByTime(1_000));
      expect(rendered()).toEqual(['bravo']);
      expect(document.body.textContent).not.toContain('charlie');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says when a project past the walk cannot be read, and asks again on Retry', () => {
    // A regression dropped the far project's automations with nothing said.
    cleanup();
    far.read = {
      data: undefined,
      isError: true,
      error: new Error('network down'),
      refetch: far.refetch,
    } as typeof far.none;
    world.set({ automations: [...ROWS, { ...automation('echo'), projectId: 'project-far' }] });
    render(
      <ConsoleDialogProvider>
        <AutomationsSidebar />
      </ConsoleDialogProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(far.refetch).toHaveBeenCalled();
  });
});
