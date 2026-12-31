import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { emptyScope } from '@oppenheimer/backend-authz';
import { Clock, loggedError } from '@oppenheimer/backend-core';
import type { PullRequestSnapshot } from '../../../github/application/pull-requests/pull-request-access.port';
import type { PullRequestReadPort } from '../../../github/application/pull-requests/pull-request-read.port';
import { PULL_REQUEST_READS } from '../../../github/github.di-tokens';
import { storedPullRequestOf } from '../../application/stored-pull-request.factory';
import type { PullRequestRepositoryPort } from '../../database/pull-request.repository.port';
import type { WatchedRepositoryRepositoryPort } from '../../database/watched-repository.repository.port';
import {
  PULL_REQUEST_REPOSITORY,
  WATCHED_REPOSITORY_REPOSITORY,
} from '../../pull-requests.di-tokens';
import { RefreshPullRequestCommand } from './refresh-pull-request.command';

/**
 * One pull request a webhook named, read from GitHub again for one workspace
 * and stored as it now is: open, or closed (kept as a tombstone until the
 * repository's next reconcile). A read GitHub refuses changes nothing; the
 * reconcile comes round within minutes and reads the repository whole.
 */
@CommandHandler(RefreshPullRequestCommand)
export class RefreshPullRequestCommandHandler
  implements ICommandHandler<RefreshPullRequestCommand, boolean>
{
  private readonly logger = new Logger(RefreshPullRequestCommandHandler.name);

  constructor(
    @Inject(WATCHED_REPOSITORY_REPOSITORY)
    private readonly watches: WatchedRepositoryRepositoryPort,
    @Inject(PULL_REQUEST_REPOSITORY)
    private readonly pulls: PullRequestRepositoryPort,
    @Inject(PULL_REQUEST_READS)
    private readonly reads: PullRequestReadPort,
    private readonly clock: Clock,
  ) {}

  async execute({
    organizationId,
    githubRepoId,
    number,
  }: RefreshPullRequestCommand): Promise<boolean> {
    const reader = await this.watches.readerForSystem(organizationId, githubRepoId);
    if (!reader) return false;
    let snapshot: PullRequestSnapshot;
    try {
      snapshot = await this.reads.pullRequest(emptyScope(reader.userId, organizationId), {
        ...reader.address,
        number,
      });
    } catch (error) {
      this.logger.log({
        message: 'A pull request a webhook named was not read again',
        githubRepoId,
        number,
        error: loggedError(error),
      });
      return false;
    }
    const readAt = this.clock.now().toDate();
    await this.pulls.upsert([storedPullRequestOf(organizationId, snapshot, readAt)]);
    return true;
  }
}
