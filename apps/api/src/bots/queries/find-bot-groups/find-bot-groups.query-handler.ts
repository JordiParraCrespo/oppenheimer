import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BOT_GROUP_REPOSITORY } from '../../bots.di-tokens';
import type { BotGroupRepositoryPort } from '../../database/bot-group.repository.port';
import type { BotGroupEntity } from '../../domain/sidebar/bot-group.entity';
import { FindBotGroupsQuery } from './find-bot-groups.query';

/** One page of the workspace's bot groups in sidebar order, narrowed by name or id. */
@QueryHandler(FindBotGroupsQuery)
export class FindBotGroupsQueryHandler
  implements IQueryHandler<FindBotGroupsQuery, { items: BotGroupEntity[]; total: number }>
{
  constructor(
    @Inject(BOT_GROUP_REPOSITORY)
    private readonly groups: BotGroupRepositoryPort,
  ) {}

  async execute({
    scope,
    q,
    ids,
    names,
    page,
    limit,
  }: FindBotGroupsQuery): Promise<{ items: BotGroupEntity[]; total: number }> {
    return this.groups.findPage(scope, { q, ids, names }, (page - 1) * limit, limit);
  }
}
