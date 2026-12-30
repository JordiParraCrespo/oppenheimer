import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { slackAccountCursor } from '../../application/slack-account-cursor.policy';
import type { SlackAccountRepositoryPort } from '../../database/slack-account.repository.port';
import type { SlackAccountEntity } from '../../domain/slack-account.entity';
import { SLACK_ACCOUNT_REPOSITORY } from '../../slack.di-tokens';
import { FindSlackAccountsPageQuery } from './find-slack-accounts-page.query';

/** One page of the Slack apps of the caller’s own bots. */
@QueryHandler(FindSlackAccountsPageQuery)
export class FindSlackAccountsPageQueryHandler
  implements IQueryHandler<FindSlackAccountsPageQuery, ListPage<SlackAccountEntity>>
{
  constructor(
    @Inject(SLACK_ACCOUNT_REPOSITORY) private readonly accounts: SlackAccountRepositoryPort,
  ) {}

  async execute({
    scope,
    botId,
    page,
  }: FindSlackAccountsPageQuery): Promise<ListPage<SlackAccountEntity>> {
    return this.accounts.findOwnPage(scope, { botId }, listPageRequestOf(page, slackAccountCursor));
  }
}
