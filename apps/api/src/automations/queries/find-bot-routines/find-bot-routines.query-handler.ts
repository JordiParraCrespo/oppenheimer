import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import {
  AUTOMATION_RUN_STATUSES,
  LISTED_RUN_STATUSES,
  RUN_HISTORY_DAYS,
} from '@oppenheimer/shared/automations';
import {
  AUTOMATION_REPOSITORY,
  AUTOMATION_RUN_REPOSITORY,
  AUTOMATION_WEBHOOK_REPOSITORY,
} from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../../database/automation-run.repository.port';
import type { AutomationWebhookRepositoryPort } from '../../database/automation-webhook.repository.port';
import type { BotRoutineListing } from '../../domain/automation-read.types';
import { FindBotRoutinesQuery } from './find-bot-routines.query';

/**
 * A bot's live routines, oldest first, each with its run digest: a page of
 * them and their total for the Routines tab, every one for the bot's tools.
 */
@QueryHandler(FindBotRoutinesQuery)
export class FindBotRoutinesQueryHandler
  implements IQueryHandler<FindBotRoutinesQuery, BotRoutineListing>
{
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(AUTOMATION_RUN_REPOSITORY)
    private readonly runs: AutomationRunRepositoryPort,
    @Inject(AUTOMATION_WEBHOOK_REPOSITORY)
    private readonly webhooks: AutomationWebhookRepositoryPort,
  ) {}

  async execute(query: FindBotRoutinesQuery): Promise<BotRoutineListing> {
    const { automations, total } = await this.routines(query);
    const since = new Date(Date.now() - RUN_HISTORY_DAYS * 86_400_000);
    const ids = automations.map((automation) => automation.id);
    const [digests, webhooks] = await Promise.all([
      this.runs.digests(
        query.scope,
        ids,
        since,
        query.withSkips ? AUTOMATION_RUN_STATUSES : LISTED_RUN_STATUSES,
      ),
      query.scope.organizationId
        ? this.webhooks.findViews(query.scope.organizationId, ids)
        : new Map(),
    ]);
    return { automations, digests, webhooks, total };
  }

  private async routines(query: FindBotRoutinesQuery) {
    if (!query.page) {
      const automations = await this.automations.findRoutinesOfBot(query.scope, query.botId);
      return { automations, total: automations.length };
    }
    const { order, ...page } = query.page;
    const listed = await this.automations.page(
      query.scope,
      { runTarget: 'bot', botId: query.botId, status: 'all', order },
      page,
    );
    return { automations: listed.items, total: listed.total };
  }
}
