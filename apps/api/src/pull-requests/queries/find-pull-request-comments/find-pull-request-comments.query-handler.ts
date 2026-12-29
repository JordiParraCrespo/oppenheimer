import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { PullRequestReadPort } from '../../../github/application/pull-requests/pull-request-read.port';
import { PULL_REQUEST_READS } from '../../../github/github.di-tokens';
import type { GithubListRead } from '../../../github/infrastructure/github-app.port';
import type { PullRequestCommentDto } from '../../dtos/pull-request.response.dto';
import { PullRequestResponseMapper } from '../../dtos/pull-request-response.mapper';
import { FindPullRequestCommentsQuery } from './find-pull-request-comments.query';

/** The comments on a pull request's lines, oldest first. */
@QueryHandler(FindPullRequestCommentsQuery)
export class FindPullRequestCommentsQueryHandler
  implements IQueryHandler<FindPullRequestCommentsQuery, GithubListRead<PullRequestCommentDto>>
{
  constructor(
    @Inject(PULL_REQUEST_READS)
    private readonly reads: PullRequestReadPort,
    private readonly mapper: PullRequestResponseMapper,
  ) {}

  async execute({
    scope,
    address,
  }: FindPullRequestCommentsQuery): Promise<GithubListRead<PullRequestCommentDto>> {
    const read = await this.reads.reviewComments(scope, address);
    return { ...read, items: read.items.map((comment) => this.mapper.toComment(comment)) };
  }
}
