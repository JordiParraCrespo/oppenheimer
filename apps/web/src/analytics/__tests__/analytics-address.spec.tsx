import { activeAccountStore } from '@oppenheimer/frontend-core';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lastAnalyticsTab } from '../lib/analytics-tab';
import { AnalyticsTabsScreen } from '../screens/analytics-tabs/analytics-tabs';

/**
 * What Analytics does with its address. What breaks this: a project that is
 * gone left in the address, or dropped from it while the workspace's list is
 * still out or stopped short; Back returning to the project that is gone; and
 * `/analytics` opening on a tab other than the one read last.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const state = vi.hoisted(() => ({
  projects: undefined as { id: string }[] | undefined,
  stoppedShort: null as Error | null,
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useProjects: () => ({ data: state.projects }),
  useProjectsStoppedShort: () => state.stoppedShort,
  useProjectPicker: () => ({ items: [], more: 0, loading: false, failed: null, search: () => {} }),
  useProject: () => ({ data: undefined, isError: false, refetch: () => {} }),
}));

vi.mock('../screens/analytics-tabs/analytics-header', async () => {
  const { AnalyticsProjectPicker } = await import(
    '../screens/analytics-tabs/analytics-project-picker'
  );
  return { AnalyticsHeader: AnalyticsProjectPicker };
});

activeAccountStore.setState({ accountId: 'account-1' });

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  state.projects = undefined;
  state.stoppedShort = null;
});

async function open(...entries: string[]) {
  const root = createRootRoute({ component: Outlet });
  const authenticated = createRoute({ getParentRoute: () => root, id: '_authenticated' });
  const analytics = createRoute({
    getParentRoute: () => authenticated,
    path: 'analytics',
    component: AnalyticsTabsScreen,
  });
  const tabs = ['ai', 'github'].map((path) =>
    createRoute({ getParentRoute: () => analytics, path, component: () => null }),
  );
  const router = createRouter({
    routeTree: root.addChildren([authenticated.addChildren([analytics.addChildren(tabs)])]),
    history: createMemoryHistory({ initialEntries: entries }),
  });
  await act(() => router.load());
  // biome-ignore lint/suspicious/noExplicitAny: a router of this spec's own, not the app's registered one.
  render(<RouterProvider router={router as any} />);
  await act(async () => {});
  return router;
}

describe('the Analytics address', () => {
  it('drops a project that is gone, in place, and keeps the tab and the range', async () => {
    state.projects = [{ id: 'p1' }];
    const router = await open('/analytics/ai', '/analytics/github?range=d30&project=gone');
    await waitFor(() => expect(router.state.location.search).toEqual({ range: 'd30' }));
    expect(router.state.location.pathname).toBe('/analytics/github');
    expect(router.history.length).toBe(2);
  });

  it('leaves the project while the list is out, stopped short, or holds it', async () => {
    const kept = { project: 'p9' };
    expect((await open('/analytics/ai?project=p9')).state.location.search).toEqual(kept);
    cleanup();
    state.projects = [{ id: 'p1' }];
    state.stoppedShort = new Error('stopped at a thousand');
    expect((await open('/analytics/ai?project=p9')).state.location.search).toEqual(kept);
    cleanup();
    state.stoppedShort = null;
    state.projects = [{ id: 'p9' }];
    expect((await open('/analytics/ai?project=p9')).state.location.search).toEqual(kept);
  });

  it('remembers the tab on screen, a return to one included', async () => {
    const router = await open('/analytics/ai');
    expect(lastAnalyticsTab()).toBe('ai');
    for (const tab of ['github', 'ai'] as const) {
      await act(() => router.history.push(`/analytics/${tab}`));
      await waitFor(() => expect(lastAnalyticsTab()).toBe(tab));
    }
  });
});
