import { Duration, Time } from '@oppenheimer/backend-core';
import type { ListAutomationRunsQueryDto } from '@oppenheimer/shared';
import { RUN_WINDOW_DAYS } from '@oppenheimer/shared/automations';
import type { RunFilters } from '../database/automation-run.repository.port';
import { pickedDayBounds } from '../domain/runs/run-history.policy';

/**
 * The runs list's query as the repository reads it. Picked days run from
 * the first one's midnight to the midnight after the last, in the reader's
 * zone; otherwise the window, back from `now`.
 */
export function runFiltersOf(query: ListAutomationRunsQueryDto, now: Date): RunFilters {
  const facets = {
    automationId: query.automationId,
    projectId: query.projectId,
    statuses: query.status,
  };
  if (query.from && query.to) {
    return { ...facets, ...pickedDayBounds(query.from, query.to, query.timeZone ?? 'UTC') };
  }
  return {
    ...facets,
    since: Time.fromDate(now).subtract(Duration.days(RUN_WINDOW_DAYS[query.window])).toDate(),
  };
}
