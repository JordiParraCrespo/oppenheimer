import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { PullRequestReadPort } from '../../../github/application/pull-requests/pull-request-read.port';
import { PULL_REQUEST_READS } from '../../../github/github.di-tokens';
import type { GithubListRead } from '../../../github/infrastructure/github-app.port';
import type { PullRequestActivityItemDto } from '../../dtos/pull-request.response.dto';
import { PullRequestResponseMapper } from '../../dtos/pull-request-response.mapper';
import { FindPullRequestActivityQuery } from './find-pull-request-activity.query';

/** A pull request's conversation: its comments, commits, reviews and events, oldest first. */
@QueryHandler(FindPullRequestActivityQuery)
export class FindPullRequestActivityQueryHandler
  implements IQueryHandler<FindPullRequestActivityQuery, GithubListRead<PullRequestActivityItemDto>>
{
  constructor(
    @Inject(PULL_REQUEST_READS)
    private readonly reads: PullRequestReadPort,
    private readonly mapper: PullRequestResponseMapper,
  ) {}

  async execute({
    scope,
    address,
  }: FindPullRequestActivityQuery): Promise<GithubListRead<PullRequestActivityItemDto>> {
    const read = await this.reads.activity(scope, address);
    return { ...read, items: read.items.map((item) => this.mapper.toActivity(item)) };
  }
}
