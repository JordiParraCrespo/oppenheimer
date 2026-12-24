import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useViewCounts } from '../screens/calendar/hooks/use-view-counts';

/**
 * The calendar header counts the scheduled runs in view from the walk of
 * every scheduled automation, which stops at a thousand. A regression drew
 * that count as complete, where the tasks due beside it say "at least".
 */

vi.mock('@tanstack/react-router', () => ({
  getRouteApi: () => ({ useSearch: () => ({ off: undefined }) }),
}));

vi.mock('../screens/calendar/hooks/use-calendar-scope', () => ({
  useCalendarScope: () => ({ slugs: [], statuses: [], projectIds: undefined }),
}));

vi.mock('../hooks/use-calendar-view', () => ({
  useCalendarView: () => ({
    range: { from: '2026-12-01', to: '2026-12-31' },
    inView: () => true,
  }),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useCalendarEvents: () => ({ data: [] }),
  useGoogleCalendarConnections: () => ({ data: [] }),
  useGoogleCalendarEvents: () => ({ data: undefined }),
  useTaskWalk: (_filter: unknown, options: { select: (walk: unknown) => unknown }) => ({
    data: options.select({ tasks: [], stoppedShort: null }),
  }),
  useScheduledAutomations: (select: (walk: unknown) => unknown) => ({
    data: select({ items: [], stoppedShort: new Error('stopped at a thousand') }),
  }),
}));

describe('useViewCounts', () => {
  it('says the runs counted are some of them when the walk stopped short', () => {
    const { result } = renderHook(() => useViewCounts());
    expect(result.current?.runsShort).toBe(true);
    expect(result.current?.dueShort).toBe(false);
  });
});
