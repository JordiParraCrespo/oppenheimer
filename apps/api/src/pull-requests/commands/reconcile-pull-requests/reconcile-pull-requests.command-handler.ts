import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { emptyScope } from '@oppenheimer/backend-authz';
import type { PullRequestDirectoryPort } from '../../../github/application/pull-request-directory.port';
import type { PullRequestListingPort } from '../../../github/application/pull-request-listing.port';
import { PULL_REQUEST_DIRECTORY, PULL_REQUEST_LISTINGS } from '../../../github/github.di-tokens';
import type { PullRequestRepositoryPort } from '../../database/pull-request.repository.port';
import type { WatchedRepositoryRepositoryPort } from '../../database/watched-repository.repository.port';
import {
  type GithubRefusalCode,
  isGoneRefusal,
  nextReconcileAt,
  type ReconcileResult,
} from '../../domain/pull-request-sync.policy';
import { PullRequestQueueMapper } from '../../pull-request-queue.mapper';
import {
  PULL_REQUEST_REPOSITORY,
  WATCHED_REPOSITORY_REPOSITORY,
} from '../../pull-requests.di-tokens';
import { ReconcilePullRequestsCommand } from './reconcile-pull-requests.command';

/**
 * One watched repository's open pull requests, read from GitHub again for one
 * workspace and stored: what it lists is written (an older answer than the
 * stored one never wins), and what it no longer lists goes. It reads as the
 * person whose watch it is, through the installation or their own token,
 * on one budget, so a repository the budget cannot fill whole is read again
 * soon for the rest (`nextReconcileAt`). A refusal keeps what was stored,
 * unless GitHub says the repository is gone for this reader (one it no
 * longer lists for them is `not_found`): that counts as answered, so the
 * queue says why rather than syncing for ever.
 */
@CommandHandler(ReconcilePullRequestsCommand)
export class ReconcilePullRequestsCommandHandler
  implements ICommandHandler<ReconcilePullRequestsCommand, ReconcileResult>
{
  private readonly logger = new Logger(ReconcilePullRequestsCommandHandler.name);

  constructor(
    @Inject(WATCHED_REPOSITORY_REPOSITORY)
    private readonly watches: WatchedRepositoryRepositoryPort,
    @Inject(PULL_REQUEST_REPOSITORY)
    private readonly pulls: PullRequestRepositoryPort,
    @Inject(PULL_REQUEST_DIRECTORY)
    private readonly directory: PullRequestDirectoryPort,
    @Inject(PULL_REQUEST_LISTINGS)
    private readonly listings: PullRequestListingPort,
    private readonly mapper: PullRequestQueueMapper,
  ) {}

  async execute({
    organizationId,
    githubRepoId,
  }: ReconcilePullRequestsCommand): Promise<ReconcileResult> {
    const startedAt = new Date();
    const reader = await this.watches.readerForSystem(organizationId, githubRepoId);
    if (!reader) {
      await this.pulls.dropRepository(organizationId, githubRepoId);
      return 'unwatched';
    }
    const scope = emptyScope(reader.userId, organizationId);
    const repository = await this.directory.repository(scope, githubRepoId);
    if (typeof repository === 'string')
      return this.refused(organizationId, githubRepoId, repository);

    const budget = this.listings.readBudget();
    const read = await this.listings.openPullRequests(scope, repository, budget);
    const refusal = read.gaps.find((gap) => gap.what === 'repository')?.refusal;
    if (refusal) return this.refused(organizationId, githubRepoId, refusal);

    const writtenAt = new Date();
    await this.pulls.reconcile({
      organizationId,
      githubRepoId,
      rows: read.snapshots.map((snapshot) =>
        this.mapper.fromSnapshot(organizationId, snapshot, writtenAt),
      ),
      listed: read.listed,
      startedAt,
    });
    const outcome = read.deferred > 0 ? 'partial' : 'whole';
    await this.pulls.recordSync({
      organizationId,
      githubRepoId,
      ...(outcome === 'whole' ? { syncedAt: writtenAt } : {}),
      refusal: null,
      dueAt: nextReconcileAt({ kind: outcome }, writtenAt),
    });
    return outcome;
  }

  /** Recorded for the queue to say; a repository gone for this reader also loses its rows. */
  private async refused(
    organizationId: string,
    githubRepoId: number,
    refusal: GithubRefusalCode,
  ): Promise<ReconcileResult> {
    const now = new Date();
    const gone = isGoneRefusal(refusal);
    if (gone) await this.pulls.clearRepository(organizationId, githubRepoId);
    await this.pulls.recordSync({
      organizationId,
      githubRepoId,
      ...(gone ? { syncedAt: now } : {}),
      refusal,
      dueAt: nextReconcileAt({ kind: 'refused', refusal }, now),
    });
    this.logger.log({ message: 'A watched repository was not reconciled', githubRepoId, refusal });
    return refusal;
  }
}
