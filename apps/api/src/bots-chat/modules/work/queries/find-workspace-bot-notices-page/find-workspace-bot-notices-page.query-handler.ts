import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../../../config/list-page';
import { botNoticeCursor } from '../../application/notices/bot-notice-cursor.policy';
import type {
  BotNoticeRepositoryPort,
  NamedBotNotice,
} from '../../database/bot-notice.repository.port';
import { BOT_NOTICE_REPOSITORY } from '../../work.di-tokens';
import { FindWorkspaceBotNoticesPageQuery } from './find-workspace-bot-notices-page.query';

/** One page of the latest notice of each bot the caller may read. */
@QueryHandler(FindWorkspaceBotNoticesPageQuery)
export class FindWorkspaceBotNoticesPageQueryHandler
  implements IQueryHandler<FindWorkspaceBotNoticesPageQuery, ListPage<NamedBotNotice>>
{
  constructor(@Inject(BOT_NOTICE_REPOSITORY) private readonly notices: BotNoticeRepositoryPort) {}

  async execute({
    scope,
    page,
  }: FindWorkspaceBotNoticesPageQuery): Promise<ListPage<NamedBotNotice>> {
    return this.notices.findWorkspacePage(scope, listPageRequestOf(page, botNoticeCursor));
  }
}
