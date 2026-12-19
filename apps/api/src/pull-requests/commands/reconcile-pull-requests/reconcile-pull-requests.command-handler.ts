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
  isStoredAt,
  nextReconcileAt,
  type ReconcileResult,
  type RepositoryWalk,
  walkStepOf,
} from '../../domain/pull-request-sync.policy';
import { PullRequestQueueMapper } from '../../pull-request-queue.mapper';
import {
  PULL_REQUEST_REPOSITORY,
  WATCHED_REPOSITORY_REPOSITORY,
} from '../../pull-requests.di-tokens';
import { ReconcilePullRequestsCommand } from './reconcile-pull-requests.command';

/**
 * One pass over a watched repository's open pull requests for one workspace,
 * read as the person whose watch it is: what it reads is written (never over
 * a newer answer), and once a walk (`walkStepOf`) has listed them all, what
 * it did not list goes. A refusal keeps what was stored, unless GitHub says
 * the repository is gone for this reader (`not_found` included): that counts
 * as answered, so the queue says why rather than syncing for ever.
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
    const passStartedAt = new Date();
    const reader = await this.watches.readerForSystem(organizationId, githubRepoId);
    if (!reader) {
      await this.pulls.dropRepository(organizationId, githubRepoId);
      return 'unwatched';
    }
    const walk = await this.pulls.walkForSystem(organizationId, githubRepoId);
    const scope = emptyScope(reader.userId, organizationId);
    const repository = await this.directory.repository(scope, githubRepoId);
    if (typeof repository === 'string')
      return this.refused(organizationId, githubRepoId, repository, walk);

    const stored = await this.pulls.storedVersionsForSystem(organizationId, githubRepoId);
    const read = await this.listings.walkOpenPullRequests(scope, repository, {
      cursor: walk.cursor,
      budget: this.listings.readBudget(),
      isStored: (number, updatedAt) => isStoredAt(stored.get(number), updatedAt),
    });
    const refusal = read.gaps.find((gap) => gap.what === 'repository')?.refusal;
    if (refusal) return this.refused(organizationId, githubRepoId, refusal, walk);

    const writtenAt = new Date();
    const step = walkStepOf({ walk, passStartedAt, deferred: read.deferred, next: read.next });
    await this.pulls.reconcile({
      organizationId,
      githubRepoId,
      rows: read.snapshots.map((one) => this.mapper.fromSnapshot(organizationId, one, writtenAt)),
      listed: read.listed,
      writtenAt,
      sweepBefore: step.sweepBefore,
    });
    await this.pulls.recordSync({
      organizationId,
      githubRepoId,
      ...(step.outcome === 'whole' ? { syncedAt: writtenAt } : {}),
      refusal: null,
      dueAt: nextReconcileAt({ kind: step.outcome }, writtenAt),
      walk: step.walk,
    });
    return step.outcome;
  }

  /** Recorded for the queue to say; a repository gone for this reader also loses its rows. */
  private async refused(
    organizationId: string,
    githubRepoId: number,
    refusal: GithubRefusalCode,
    walk: RepositoryWalk,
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
      // A walk resumes where it stopped once GitHub answers again; one over rows now cleared ends.
      walk: gone ? { cursor: null, startedAt: null } : walk,
    });
    this.logger.log({ message: 'A watched repository was not reconciled', githubRepoId, refusal });
    return refusal;
  }
}
