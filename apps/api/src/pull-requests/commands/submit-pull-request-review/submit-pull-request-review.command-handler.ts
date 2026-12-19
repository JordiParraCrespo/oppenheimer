import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import type { InstallationPullRequestAddress } from '../../../github/application/pull-request-access.port';
import type { PullRequestWritePort } from '../../../github/application/pull-request-write.port';
import { GithubErrors } from '../../../github/domain/github.errors';
import { PULL_REQUEST_WRITES } from '../../../github/github.di-tokens';
import { requireApp } from '../../application/app-address.policy';
import type { PullRequestSyncJobsPort } from '../../application/pull-request-sync-jobs.port';
import type { PullRequestRepositoryPort } from '../../database/pull-request.repository.port';
import { refreshDelayMs } from '../../domain/pull-request-sync.policy';
import { PULL_REQUEST_REPOSITORY, PULL_REQUEST_SYNC_JOBS } from '../../pull-requests.di-tokens';
import { SubmitPullRequestReviewCommand } from './submit-pull-request-review.command';

const EVENTS = {
  comment: 'COMMENT',
  approve: 'APPROVE',
  approve_and_merge: 'APPROVE',
  request_changes: 'REQUEST_CHANGES',
} as const;

type Submitted = { merged: boolean; autoMerge: boolean };

/**
 * Submits a review in the caller's own name, with the line comments pending in
 * the console. Approve only approves; the caller merges later. Approve and
 * merge posts the approval, then merges at once when GitHub allows it, and
 * otherwise turns on GitHub's auto-merge so it merges once the required checks
 * pass. When the repository does not allow auto-merge the pull request waits
 * rather than anything being forced. What happened to the merge is the one
 * thing answered. The stored row follows at once: closed when it merged,
 * else read again, since a review moves its blocker.
 */
@CommandHandler(SubmitPullRequestReviewCommand)
export class SubmitPullRequestReviewCommandHandler
  implements ICommandHandler<SubmitPullRequestReviewCommand, Submitted>
{
  constructor(
    @Inject(PULL_REQUEST_WRITES)
    private readonly writes: PullRequestWritePort,
    @Inject(PULL_REQUEST_REPOSITORY)
    private readonly pulls: PullRequestRepositoryPort,
    @Inject(PULL_REQUEST_SYNC_JOBS)
    private readonly jobs: PullRequestSyncJobsPort,
  ) {}

  async execute({ scope, address, review }: SubmitPullRequestReviewCommand): Promise<Submitted> {
    // A review is made in the caller's name, which only the App's repositories take.
    const app = requireApp(address);
    await this.writes.submitReview(scope, scope.userId, app, {
      event: EVENTS[review.verdict],
      body: review.body,
      comments: review.comments,
    });
    const submitted = await this.mergeIfAsked(scope, app, review.verdict);
    const organizationId = scope.organizationId;
    if (organizationId && submitted.merged) {
      await this.pulls.close(organizationId, app.githubRepoId, app.number, new Date());
    } else if (organizationId) {
      await this.jobs.refresh(
        organizationId,
        app.githubRepoId,
        app.number,
        refreshDelayMs('review'),
      );
    }
    return submitted;
  }

  private async mergeIfAsked(
    scope: SubmitPullRequestReviewCommand['scope'],
    app: InstallationPullRequestAddress,
    verdict: SubmitPullRequestReviewCommand['review']['verdict'],
  ): Promise<Submitted> {
    if (verdict !== 'approve_and_merge') return { merged: false, autoMerge: false };
    try {
      await this.writes.merge(scope, scope.userId, app, 'squash');
      return { merged: true, autoMerge: false };
    } catch (error) {
      if (!(error instanceof AppError && error.code === GithubErrors.MERGE_REFUSED.code))
        throw error;
    }
    const autoMerge = await this.writes.enableAutoMerge(scope, scope.userId, app, 'squash');
    return { merged: false, autoMerge };
  }
}
