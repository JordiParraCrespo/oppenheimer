import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { BOT_APPROVAL_REPOSITORY } from '../../bots-chat.di-tokens';
import type {
  BotApprovalRepositoryPort,
  NamedBotApproval,
} from '../../database/bot-approval.repository.port';
import { botApprovalListCursor } from '../../domain/messages/bot-list-cursor.policy';
import { FindWorkspaceBotApprovalsPageQuery } from './find-workspace-bot-approvals-page.query';

/** One page of the workspace’s approvals in one status, across its bots. */
@QueryHandler(FindWorkspaceBotApprovalsPageQuery)
export class FindWorkspaceBotApprovalsPageQueryHandler
  implements IQueryHandler<FindWorkspaceBotApprovalsPageQuery, ListPage<NamedBotApproval>>
{
  constructor(
    @Inject(BOT_APPROVAL_REPOSITORY) private readonly approvals: BotApprovalRepositoryPort,
  ) {}

  async execute({
    scope,
    status,
    page,
  }: FindWorkspaceBotApprovalsPageQuery): Promise<ListPage<NamedBotApproval>> {
    return this.approvals.findWorkspacePage(
      scope,
      status,
      listPageRequestOf(page, {
        decode: (cursor) => botApprovalListCursor.decode(cursor, status),
      }),
    );
  }
}
