import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { emptyScope } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import type { GithubRefusal, OrganizationId } from '@oppenheimer/shared';
import type { PullRequestDirectoryPort } from '../../../github/application/pull-requests/pull-request-directory.port';
import { PULL_REQUEST_DIRECTORY } from '../../../github/github.di-tokens';
import { RepositoryWalkResolver } from '../../application/repository-walk.resolver';
import { storedPullRequestOf } from '../../application/stored-pull-request.factory';
import type { PullRequestRepositoryPort } from '../../database/pull-request.repository.port';
import type { WatchedRepositoryRepositoryPort } from '../../database/watched-repository.repository.port';
import {
  IDLE_WALK,
  isGoneRefusal,
  nextReconcileAt,
  type ReconcileResult,
  type RepositoryWalk,
  walkStepOf,
} from '../../domain/pull-request-sync.policy';
import {
  PULL_REQUEST_REPOSITORY,
  WATCHED_REPOSITORY_REPOSITORY,
} from '../../pull-requests.di-tokens';
import { ReconcilePullRequestsCommand } from './reconcile-pull-requests.command';

/**
 * One pass over a watched repository's open pull requests for one workspace,
 * read as the person whose watch it is: what it reads is written (never over
 * a newer answer), and once a walk (`walkStepOf`) has listed and read them
 * all, what it did not list goes. A refusal keeps what was stored, unless GitHub says the
 * repository is gone for this reader (`not_found` included): that counts as answered.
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
    private readonly walks: RepositoryWalkResolver,
    private readonly clock: Clock,
  ) {}

  async execute({
    organizationId,
    githubRepoId,
  }: ReconcilePullRequestsCommand): Promise<ReconcileResult> {
    const passStartedAt = this.clock.now().toDate();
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

    const startedAt = walk.startedAt ?? passStartedAt;
    const stored = await this.pulls.storedVersionsForSystem(organizationId, githubRepoId);
    const read = await this.walks.pass(scope, repository, { ...walk, startedAt }, stored);
    const refusal = read.gaps.find((gap) => gap.what === 'repository')?.refusal;
    if (refusal) return this.refused(organizationId, githubRepoId, refusal, walk);

    // Read again: GitHub was read since, and what it said is as of now.
    const writtenAt = this.clock.now().toDate();
    const step = walkStepOf({ startedAt, resumedFrom: walk.cursor, ...read });
    await this.pulls.reconcile({
      organizationId,
      githubRepoId,
      rows: read.snapshots.map((one) => storedPullRequestOf(organizationId, one, writtenAt)),
      listed: read.listed,
      writtenAt,
      sweepBefore: step.sweepBefore,
    });
    // What it read is kept; the rest waits for the limit to reset.
    if (read.rateLimited)
      return this.refused(organizationId, githubRepoId, 'rate_limited', step.walk);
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
    organizationId: OrganizationId,
    githubRepoId: number,
    refusal: GithubRefusal,
    walk: RepositoryWalk,
  ): Promise<ReconcileResult> {
    const now = this.clock.now().toDate();
    const gone = isGoneRefusal(refusal);
    if (gone) await this.pulls.clearRepository(organizationId, githubRepoId);
    await this.pulls.recordSync({
      organizationId,
      githubRepoId,
      ...(gone ? { syncedAt: now } : {}),
      refusal,
      dueAt: nextReconcileAt({ kind: 'refused', refusal }, now),
      // A walk resumes where it stopped once GitHub answers again; one over rows now cleared ends.
      walk: gone ? IDLE_WALK : walk,
    });
    this.logger.log({ message: 'A watched repository was not reconciled', githubRepoId, refusal });
    return refusal;
  }
}
