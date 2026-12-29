import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { SlackAccountNotFoundError } from '../../application/slack-errors.factory';
import type { SlackAccountRepositoryPort } from '../../database/slack-account.repository.port';
import type { SlackAccountResponseDto } from '../../dtos/slack-account.response.dto';
import { SlackAccountResponseMapper } from '../../dtos/slack-account-response.mapper';
import { SLACK_ACCOUNT_REPOSITORY } from '../../slack.di-tokens';
import { FindSlackAccountQuery } from './find-slack-account.query';

/** One of the caller's own Slack apps; the connect route reads its answer back through it. */
@QueryHandler(FindSlackAccountQuery)
export class FindSlackAccountQueryHandler
  implements IQueryHandler<FindSlackAccountQuery, SlackAccountResponseDto>
{
  constructor(
    @Inject(SLACK_ACCOUNT_REPOSITORY) private readonly accounts: SlackAccountRepositoryPort,
    private readonly mapper: SlackAccountResponseMapper,
  ) {}

  async execute({ scope, accountId }: FindSlackAccountQuery): Promise<SlackAccountResponseDto> {
    const found = await this.accounts.findOwnById(scope, accountId);
    if (found.isNone()) {
      throw new SlackAccountNotFoundError({ extensions: { accountId } });
    }
    return this.mapper.toResponse(found.unwrap());
  }
}
