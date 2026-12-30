import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AutomationListingResolver } from '../../application/automation-listing.resolver';
import type { AutomationPage } from '../../domain/automation-read.types';
import { FindAutomationsQuery } from './find-automations.query';

/**
 * The table and the sidebar: one page of the live session automations under
 * the filters, each with what its runs say, and the facets the filter row offers.
 */
@QueryHandler(FindAutomationsQuery)
export class FindAutomationsQueryHandler
  implements IQueryHandler<FindAutomationsQuery, AutomationPage>
{
  constructor(private readonly listings: AutomationListingResolver) {}

  execute(query: FindAutomationsQuery): Promise<AutomationPage> {
    return this.listings.page(
      query.scope,
      { ...query.filter, runTarget: 'session' },
      { page: query.page, limit: query.limit },
    );
  }
}
