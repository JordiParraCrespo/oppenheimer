import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AUTOMATION_RUN_STATUSES } from '@oppenheimer/shared/automations';
import { AutomationListingResolver } from '../../application/automation-listing.resolver';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import type { BotRoutineListing } from '../../domain/automation-read.types';
import { FindBotRoutinesQuery } from './find-bot-routines.query';

/** One page of a bot's live routines and their total, each with its runs, skips included. */
@QueryHandler(FindBotRoutinesQuery)
export class FindBotRoutinesQueryHandler
  implements IQueryHandler<FindBotRoutinesQuery, BotRoutineListing>
{
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly listings: AutomationListingResolver,
  ) {}

  async execute(query: FindBotRoutinesQuery): Promise<BotRoutineListing> {
    const { order, ...page } = query.page;
    const rows = await this.automations.page(
      query.scope,
      { runTarget: 'bot', botId: query.botId, status: 'all', order },
      page,
    );
    const listing = await this.listings.listing(query.scope, rows.items, {
      statuses: AUTOMATION_RUN_STATUSES,
      webhooks: true,
    });
    return { ...listing, total: rows.total };
  }
}
