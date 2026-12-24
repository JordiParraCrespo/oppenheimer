import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PLAN_NAV_IDS,
  PLAN_NAV_ORDER_KEY,
  planLanding,
  storedPlanNavOrder,
} from '../lib/plan-nav-order';
import { usePlanNavOrder } from '../plan-sidebar/hooks/use-plan-nav-order';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * The order a reader dragged Plan's views into comes back on the next
 * visit; anything else in storage never drops or duplicates a view, one this
 * build added since takes its default place, and Plan opens on the view at
 * the top. An order stored while the Inbox was Plan's first view reads
 * without it, and opens on the view after it. Artifacts, which joined last,
 * is passed over while its flag is off.
 */

const DEFAULT = [...PLAN_NAV_IDS];
const store = (raw: string) => accountStorage.setItem(PLAN_NAV_ORDER_KEY, raw);
const item = (id: string) => ({ id, data: {} });

afterEach(() => window.localStorage.clear());

const ON = { artifactsOn: true };

describe('storedPlanNavOrder', () => {
  it('is the default order with nothing stored', () => {
    expect(storedPlanNavOrder()).toEqual(DEFAULT);
  });

  it('drops unknown and repeated ids, the former Inbox among them, and appends the rest', () => {
    store(JSON.stringify(['inbox', 'calendar', 'gone', 'calendar', 'tasks']));
    expect(storedPlanNavOrder()).toEqual([
      'calendar',
      'tasks',
      'todo',
      'milestones',
      'projects',
      'artifacts',
    ]);
  });

  it.each(['{not json', '{}', '"tasks"'])('falls back to the default order on %s', (raw) => {
    store(raw);
    expect(storedPlanNavOrder()).toEqual(DEFAULT);
  });
});

describe('planLanding', () => {
  it('opens on the board for a reader who never dragged', () => {
    expect(planLanding(ON)).toBe('/plan');
  });

  it('opens on the view the reader dragged to the top', () => {
    store(JSON.stringify(['calendar', 'tasks', 'todo', 'milestones', 'projects']));
    expect(planLanding(ON)).toBe('/plan/calendar');
  });

  it('opens on the view after the Inbox for an order that led with it', () => {
    store(JSON.stringify(['inbox', 'todo', 'tasks']));
    expect(planLanding(ON)).toBe('/plan/todo');
  });

  it('opens on the gallery for a reader who dragged Artifacts to the top', () => {
    store(JSON.stringify(['artifacts', 'todo']));
    expect(planLanding(ON)).toBe('/plan/artifacts');
  });

  it('opens on the next view while Artifacts is switched off', () => {
    // Landing on a gallery the workspace has turned off shows a page that refuses to load.
    store(JSON.stringify(['artifacts', 'todo']));
    expect(planLanding({ artifactsOn: false })).toBe('/plan/todo');
  });
});

describe('usePlanNavOrder', () => {
  it('draws and keeps the order a drop settles on', () => {
    const { result } = renderHook(() => usePlanNavOrder());

    act(() => result.current.handlers.onDragStart(item('calendar')));
    act(() => result.current.handlers.onDragEnd({ active: item('calendar'), over: item('tasks') }));

    expect(result.current.order).toEqual([
      'calendar',
      'tasks',
      'todo',
      'milestones',
      'projects',
      'artifacts',
    ]);
    expect(storedPlanNavOrder()).toEqual([
      'calendar',
      'tasks',
      'todo',
      'milestones',
      'projects',
      'artifacts',
    ]);
  });

  it('keeps the order when a drag is cancelled', () => {
    const { result } = renderHook(() => usePlanNavOrder());
    act(() => result.current.handlers.onDragStart(item('tasks')));
    act(() => result.current.handlers.onDragCancel());
    expect(result.current.order).toEqual(DEFAULT);
  });
});
