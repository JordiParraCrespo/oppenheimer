import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { RUN_WINDOW_DAYS, zonedWallTimeToInstant } from '@oppenheimer/shared/automations';
import { AUTOMATION_RUN_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRunRepositoryPort } from '../../database/automation-run.repository.port';
import type { RunPage } from '../../domain/automation-read.types';
import { FindAutomationRunsQuery } from './find-automation-runs.query';

/** Midnight starting `day` in `timeZone`, as an instant. */
function midnightOf(day: string, timeZone: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(zonedWallTimeToInstant({ year, month, day: date, hour: 0, minute: 0 }, timeZone));
}

/**
 * The instants a page reads between: picked days from the first one's
 * midnight to the midnight after the last, in the reader's zone; otherwise
 * the window, back from now.
 */
function periodOf(filters: FindAutomationRunsQuery['filters']): { since: Date; until?: Date } {
  if (filters.from && filters.to) {
    const zone = filters.timeZone ?? 'UTC';
    const after = new Date(Date.parse(`${filters.to}T00:00:00Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    return {
      since: midnightOf(filters.from, zone),
      until: midnightOf(after, zone),
    };
  }
  return { since: new Date(Date.now() - RUN_WINDOW_DAYS[filters.window] * 86_400_000) };
}

/**
 * The Runs tab, and one automation's runs: a page (ten by default), newest first,
 * with the total for "1–10 of 65" and the per-tab counts under the same facets.
 */
@QueryHandler(FindAutomationRunsQuery)
export class FindAutomationRunsQueryHandler
  implements IQueryHandler<FindAutomationRunsQuery, RunPage>
{
  constructor(
    @Inject(AUTOMATION_RUN_REPOSITORY)
    private readonly runs: AutomationRunRepositoryPort,
  ) {}

  execute(query: FindAutomationRunsQuery): Promise<RunPage> {
    const { filters } = query;
    return this.runs.page(
      query.scope,
      {
        automationId: filters.automationId,
        projectId: filters.projectId,
        statuses: filters.status,
        ...periodOf(filters),
      },
      filters.page,
      filters.limit,
    );
  }
}
