import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AutomationRunMapper } from '../../automation-run.mapper';
import { AUTOMATION_RUN_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRunRepositoryPort } from '../../database/automation-run.repository.port';
import type { RunPage } from '../../domain/automation-read.types';
import { FindAutomationRunsQuery } from './find-automation-runs.query';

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
    private readonly mapper: AutomationRunMapper,
  ) {}

  execute(query: FindAutomationRunsQuery): Promise<RunPage> {
    const { filters } = query;
    return this.runs.page(
      query.scope,
      this.mapper.toRunFilters(filters, new Date()),
      filters.page,
      filters.limit,
    );
  }
}
