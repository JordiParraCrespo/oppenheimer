import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { GithubErrors } from '../../../github/domain/github.errors';
import { addressKeyOf } from '../../../github/domain/repository-address.policy';
import { PullRequestNoActiveOrganizationError } from '../../application/pull-request-errors.factory';
import type { PullRequestSyncJobsPort } from '../../application/pull-request-sync-jobs.port';
import { WatchedRepositoriesResolver } from '../../application/watched-repositories.resolver';
import type { PullRequestRepositoryPort } from '../../database/pull-request.repository.port';
import type { WatchedRepositoryRepositoryPort } from '../../database/watched-repository.repository.port';
import {
  PULL_REQUEST_REPOSITORY,
  PULL_REQUEST_SYNC_JOBS,
  WATCHED_REPOSITORY_REPOSITORY,
} from '../../pull-requests.di-tokens';
import { SetRepositoryWatchCommand } from './set-repository-watch.command';

/**
 * Watch a repository, or stop: only one the workspace's installations cover or
 * the caller's tokens open. Watching starts its sync at once, so the queue
 * fills within seconds; the last watch in the workspace going takes its
 * stored pull requests with it.
 */
@CommandHandler(SetRepositoryWatchCommand)
export class SetRepositoryWatchCommandHandler
  implements ICommandHandler<SetRepositoryWatchCommand, void>
{
  constructor(
    private readonly watched: WatchedRepositoriesResolver,
    @Inject(WATCHED_REPOSITORY_REPOSITORY)
    private readonly watches: WatchedRepositoryRepositoryPort,
    @Inject(PULL_REQUEST_REPOSITORY)
    private readonly pulls: PullRequestRepositoryPort,
    @Inject(PULL_REQUEST_SYNC_JOBS)
    private readonly jobs: PullRequestSyncJobsPort,
  ) {}

  async execute({ scope, repository, watching }: SetRepositoryWatchCommand): Promise<void> {
    const key = addressKeyOf(repository);
    const covered = (await this.watched.all(scope)).some(
      (entry) => addressKeyOf(entry.repository) === key,
    );
    if (!covered) {
      throw new AppError(GithubErrors.REPOSITORY_NOT_IN_INSTALLATION, {
        detail: `Repository ${repository.githubRepoId} is not covered by this workspace's installations or opened by your tokens`,
      });
    }
    const { organizationId } = scope;
    if (!organizationId) throw new PullRequestNoActiveOrganizationError();
    const { githubRepoId } = repository;
    if (watching) {
      await this.watches.watch(scope, repository);
      await this.pulls.track(organizationId, githubRepoId);
      await this.jobs.reconcile(organizationId, githubRepoId);
      return;
    }
    await this.watches.unwatch(scope, repository);
    // A watch made through a token counts for the installation that now covers
    // the repository, so stopping it there stops that one too.
    if (repository.kind === 'installation') {
      await this.watches.unwatch(scope, { kind: 'tokens', githubRepoId });
    }
    if (!(await this.watches.readerForSystem(organizationId, githubRepoId))) {
      await this.pulls.dropRepository(organizationId, githubRepoId);
    }
  }
}
