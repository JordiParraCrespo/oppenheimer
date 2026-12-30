import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { PullRequestReadPort } from '../../../github/application/pull-requests/pull-request-read.port';
import { PULL_REQUEST_READS } from '../../../github/github.di-tokens';
import type { GithubListRead } from '../../../github/infrastructure/github-app.port';
import type { PullRequestFileDto } from '../../dtos/pull-request.response.dto';
import { PullRequestResponseMapper } from '../../dtos/pull-request-response.mapper';
import { FindPullRequestFilesQuery } from './find-pull-request-files.query';

/** A pull request's files with their unified diffs, as GitHub hands them over. */
@QueryHandler(FindPullRequestFilesQuery)
export class FindPullRequestFilesQueryHandler
  implements IQueryHandler<FindPullRequestFilesQuery, GithubListRead<PullRequestFileDto>>
{
  constructor(
    @Inject(PULL_REQUEST_READS)
    private readonly reads: PullRequestReadPort,
    private readonly mapper: PullRequestResponseMapper,
  ) {}

  async execute({
    scope,
    address,
  }: FindPullRequestFilesQuery): Promise<GithubListRead<PullRequestFileDto>> {
    const read = await this.reads.files(scope, address);
    return { ...read, items: read.items.map((file) => this.mapper.toFile(file)) };
  }
}
