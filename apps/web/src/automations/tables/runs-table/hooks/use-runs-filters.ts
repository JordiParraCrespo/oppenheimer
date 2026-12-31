import { useNow } from '@oppenheimer/design-system-web';
import type { RunsFilter } from '@oppenheimer/frontend-consumer';
import { todayIn, viewerTimeZone } from '@oppenheimer/frontend-web';
import { type AutomationRunStatus, UNFINISHED_RUN_STATUSES } from '@oppenheimer/shared/automations';
import { getRouteApi } from '@tanstack/react-router';
import { useMemo } from 'react';
import {
  clampedRunDays,
  DEFAULT_RUN_RANGE,
  type RunRange,
  type RunStatusTab,
  type RunsSearch,
  runDaysOf,
} from '../lib/runs-search';

/** What each pill asks the API for; `all` is the listed statuses, the API's default. */
const TAB_STATUSES: Record<RunStatusTab, readonly AutomationRunStatus[] | undefined> = {
  all: undefined,
  completed: ['completed'],
  failed: ['failed'],
  running: UNFINISHED_RUN_STATUSES,
};

/** Pages of ten, as the foot reads "1–10 of 65". */
export const RUNS_PAGE_SIZE = 10;

/** The two routes that draw the list, each declaring `runsSearchSchema`. */
const overview = getRouteApi('/_authenticated/automations/runs');
const automation = getRouteApi('/_authenticated/automations/$automationId');

/**
 * The search is read from the route that draws the list, as its schema left
 * it (`runsSearchSchema`). A default is written as no key, so an unfiltered
 * list is a clean URL, and narrowing any facet goes back to page one.
 */
export function useRunsFilters(scope: { automationId?: string }) {
  const route = scope.automationId ? automation : overview;
  const search: RunsSearch = route.useSearch();
  const navigate = route.useNavigate();
  const today = todayIn(useNow(60_000));
  const picked = search.from && search.to ? { from: search.from, to: search.to } : undefined;

  const state = {
    status: search.status ?? 'all',
    automation: search.automation ?? null,
    project: search.project ?? null,
    /** Undefined while picked days are on. */
    range: picked ? undefined : (search.range ?? DEFAULT_RUN_RANGE),
    days: picked ?? runDaysOf(search.range ?? DEFAULT_RUN_RANGE, today),
    page: search.page ?? 1,
  };

  // The URL's own history entry, replaced: a filter is not a page to go Back to.
  const write = (patch: Partial<RunsSearch>) =>
    navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });

  // One object per filter, not per render: the list reads it through
  // `useDeferredValue`, which would otherwise render again in the background
  // for every new object that asks for the same page.
  const automationId = scope.automationId ?? state.automation ?? undefined;
  const projectId = scope.automationId ? undefined : (state.project ?? undefined);
  const filter: RunsFilter = useMemo(
    () => ({
      automationId,
      projectId,
      statuses: TAB_STATUSES[state.status],
      from: state.days.from,
      to: state.days.to,
      timeZone: viewerTimeZone(),
      page: state.page,
      limit: RUNS_PAGE_SIZE,
    }),
    [automationId, projectId, state.status, state.days.from, state.days.to, state.page],
  );

  const dirty =
    state.status !== 'all' ||
    state.range !== DEFAULT_RUN_RANGE ||
    (!scope.automationId && (state.automation !== null || state.project !== null));

  return {
    state,
    filter,
    dirty,
    setStatus: (status: RunStatusTab) =>
      write({ status: status === 'all' ? undefined : status, page: undefined }),
    setAutomation: (automation: string | null) =>
      write({ automation: automation ?? undefined, page: undefined }),
    setProject: (project: string | null) =>
      write({ project: project ?? undefined, page: undefined }),
    today,
    setRange: (range: RunRange) =>
      write({
        range: range === DEFAULT_RUN_RANGE ? undefined : range,
        from: undefined,
        to: undefined,
        page: undefined,
      }),
    setDays: (days: { from: string; to: string }) =>
      write({ range: undefined, ...clampedRunDays(days.from, days.to), page: undefined }),
    setPage: (page: number) => write({ page: page === 1 ? undefined : page }),
    clear: () =>
      write({
        status: undefined,
        automation: undefined,
        project: undefined,
        range: undefined,
        from: undefined,
        to: undefined,
        page: undefined,
      }),
  };
}
