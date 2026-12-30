import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AutomationListingResolver } from '../../application/automation-listing.resolver';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import type { AutomationListing } from '../../domain/automation-read.types';
import { FindEveryBotRoutineQuery } from './find-every-bot-routine.query';

/** Every live routine of a bot, oldest first, with the runs that became turns and the webhook URLs. */
@QueryHandler(FindEveryBotRoutineQuery)
export class FindEveryBotRoutineQueryHandler
  implements IQueryHandler<FindEveryBotRoutineQuery, AutomationListing>
{
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly listings: AutomationListingResolver,
  ) {}

  async execute(query: FindEveryBotRoutineQuery): Promise<AutomationListing> {
    const routines = await this.automations.findRoutinesOfBot(query.scope, query.botId);
    return this.listings.listing(query.scope, routines, { webhooks: true });
  }
}
