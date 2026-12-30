import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AutomationListingResolver } from '../../application/automation-listing.resolver';
import type { AutomationPage } from '../../domain/automation-read.types';
import { FindRoutinesQuery } from './find-routines.query';

/** One page of the workspace's live bot routines, oldest first, each with its run digest and webhook URL. */
@QueryHandler(FindRoutinesQuery)
export class FindRoutinesQueryHandler implements IQueryHandler<FindRoutinesQuery, AutomationPage> {
  constructor(private readonly listings: AutomationListingResolver) {}

  execute(query: FindRoutinesQuery): Promise<AutomationPage> {
    return this.listings.page(
      query.scope,
      { ...query.filter, runTarget: 'bot' },
      { page: query.page, limit: query.limit },
      { webhooks: true },
    );
  }
}
