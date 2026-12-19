import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { RUN_HISTORY_DAYS } from '@oppenheimer/shared/automations';
import { AUTOMATION_REPOSITORY, AUTOMATION_RUN_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../../database/automation-run.repository.port';
import type { AutomationPage } from '../../domain/automation-read.types';
import { FindAutomationsQuery } from './find-automations.query';

/**
 * The table and the sidebar: one page of the live session automations under
 * the filters, each with what its runs say — whether one is running, how many
 * ran in the window, and the last six — and the facets the filter row offers.
 * The same few queries for a page, however long the list.
 */
@QueryHandler(FindAutomationsQuery)
export class FindAutomationsQueryHandler
  implements IQueryHandler<FindAutomationsQuery, AutomationPage>
{
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(AUTOMATION_RUN_REPOSITORY)
    private readonly runs: AutomationRunRepositoryPort,
  ) {}

  async execute(query: FindAutomationsQuery): Promise<AutomationPage> {
    const [page, facets] = await Promise.all([
      this.automations.page(
        query.scope,
        { ...query.filter, runTarget: 'session' },
        { page: query.page, limit: query.limit },
      ),
      this.automations.facets(query.scope, 'session'),
    ]);
    const since = new Date(Date.now() - RUN_HISTORY_DAYS * 86_400_000);
    const digests = await this.runs.digests(
      query.scope,
      page.items.map((automation) => automation.id),
      since,
    );
    return {
      automations: page.items,
      digests,
      total: page.total,
      counts: page.counts,
      facets,
    };
  }
}
