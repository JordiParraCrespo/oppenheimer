import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BOT_NOTICE_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotNoticeRepositoryPort } from '../../database/bot-notice.repository.port';
import {
  FindWorkspaceBotNoticesQuery,
  type WorkspaceBotNotice,
} from './find-workspace-bot-notices.query';

/**
 * The workspace's bots' latest notices, newest first, every one: a bot keeps
 * one at most (`UQ_bot_notice_bot`), so there are no more than the bots the
 * caller may read. The Inbox's lines from bots, read through the caller's
 * scope with each bot's name.
 */
@QueryHandler(FindWorkspaceBotNoticesQuery)
export class FindWorkspaceBotNoticesQueryHandler
  implements IQueryHandler<FindWorkspaceBotNoticesQuery, WorkspaceBotNotice[]>
{
  constructor(@Inject(BOT_NOTICE_REPOSITORY) private readonly notices: BotNoticeRepositoryPort) {}

  execute({ scope }: FindWorkspaceBotNoticesQuery): Promise<WorkspaceBotNotice[]> {
    return this.notices.findInWorkspace(scope);
  }
}
