import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { PullRequestDirectoryPort } from '../../../github/application/pull-requests/pull-request-directory.port';
import { PULL_REQUEST_DIRECTORY } from '../../../github/github.di-tokens';
import { PullRequestNoActiveOrganizationError } from '../../application/pull-request-errors.factory';
import type {
  PullRequestQueueFilter,
  PullRequestRepositoryPort,
} from '../../database/pull-request.repository.port';
import type { WatchedRepositoryRepositoryPort } from '../../database/watched-repository.repository.port';
import type { PullRequestQueueResponseDto } from '../../dtos/pull-request.response.dto';
import { PullRequestQueueResponseMapper } from '../../dtos/pull-request-queue-response.mapper';
import {
  PULL_REQUEST_REPOSITORY,
  WATCHED_REPOSITORY_REPOSITORY,
} from '../../pull-requests.di-tokens';
import { FindPullRequestsQuery } from './find-pull-requests.query';

/**
 * One page of the queue, from the stored open pull requests of the
 * repositories the reader watches: narrowed to a scope, a lane and a search
 * in SQL, with every scope's and lane's count from the same rows, so the
 * controls and the list never disagree. It asks GitHub nothing: the sync
 * keeps the rows current, and the answer says how fresh they are
 * (`syncedAt`) or that a repository is still being read (`syncing`).
 */
@QueryHandler(FindPullRequestsQuery)
export class FindPullRequestsQueryHandler
  implements IQueryHandler<FindPullRequestsQuery, PullRequestQueueResponseDto>
{
  constructor(
    @Inject(PULL_REQUEST_DIRECTORY)
    private readonly directory: PullRequestDirectoryPort,
    @Inject(WATCHED_REPOSITORY_REPOSITORY)
    private readonly watches: WatchedRepositoryRepositoryPort,
    @Inject(PULL_REQUEST_REPOSITORY)
    private readonly pulls: PullRequestRepositoryPort,
    private readonly mapper: PullRequestQueueResponseMapper,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, filter }: FindPullRequestsQuery): Promise<PullRequestQueueResponseDto> {
    if (!scope.organizationId) throw new PullRequestNoActiveOrganizationError();
    const [watches, viewerLogin] = await Promise.all([
      this.watches.findOwn(scope),
      this.directory.viewerLogin(scope),
    ]);
    // A token watch counts for the installation that now covers its
    // repository: one repository, whichever way it is reached.
    const githubRepoIds = [...new Set(watches.map((watch) => watch.githubRepoId))].filter(
      (id) => filter.githubRepoId === undefined || id === filter.githubRepoId,
    );
    const queue: PullRequestQueueFilter = {
      queue: filter.scope,
      ...(filter.lane ? { lane: filter.lane } : {}),
      ...(filter.q ? { q: filter.q } : {}),
      page: filter.page,
      limit: filter.limit,
      githubRepoIds,
      viewerLogin,
    };
    const [page, syncs] = await Promise.all([
      this.pulls.page(scope, queue),
      this.pulls.syncStates(scope, githubRepoIds),
    ]);
    return this.mapper.toQueue({ page, syncs, filter: queue, now: this.clock.now().toDate() });
  }
}
