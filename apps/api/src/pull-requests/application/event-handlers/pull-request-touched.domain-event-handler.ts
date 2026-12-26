import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PullRequestTouchedDomainEvent } from '../../../github/domain/events/pull-request-touched.domain-event';
import type { PullRequestRepositoryPort } from '../../database/pull-request.repository.port';
import { refreshDelayMs } from '../../domain/pull-request-sync.policy';
import { PULL_REQUEST_REPOSITORY, PULL_REQUEST_SYNC_JOBS } from '../../pull-requests.di-tokens';
import type { PullRequestSyncJobsPort } from '../pull-request-sync-jobs.port';

/**
 * A webhook said a repository's pull requests moved: for every workspace that
 * watches the repository, a pull request that closed is marked closed at
 * once (guarded by GitHub's `updated_at`, so a late `closed` never hides a
 * reopen), and one with no row yet is read again, since a reconcile may be
 * about to store it open from an answer read before it closed; one that
 * changed is read again a moment later, once per burst
 * (`refreshDelayMs`). A status names a commit, so the pull requests at that
 * head are the ones read. Workspaces that do not watch the repository are
 * not touched: they have no rows.
 */
@Injectable()
export class PullRequestTouchedDomainEventHandler {
  constructor(
    @Inject(PULL_REQUEST_REPOSITORY)
    private readonly pulls: PullRequestRepositoryPort,
    @Inject(PULL_REQUEST_SYNC_JOBS)
    private readonly jobs: PullRequestSyncJobsPort,
  ) {}

  // `suppressErrors: true`: the reconcile (`RECONCILE_INTERVAL_MS`) reads what this missed.
  @OnEvent(PullRequestTouchedDomainEvent.name, { suppressErrors: true })
  async handle(
    event: Pick<
      PullRequestTouchedDomainEvent,
      'githubRepoId' | 'kind' | 'numbers' | 'moved' | 'headSha' | 'updatedAt'
    >,
  ): Promise<void> {
    const organizations = await this.pulls.organizationsTrackingForSystem(event.githubRepoId);
    for (const organizationId of organizations) {
      if (event.kind === 'closed' && event.updatedAt) {
        for (const number of event.numbers) {
          const stored = await this.pulls.close(
            organizationId,
            event.githubRepoId,
            number,
            new Date(event.updatedAt),
          );
          if (!stored) {
            await this.jobs.refresh(
              organizationId,
              event.githubRepoId,
              number,
              refreshDelayMs('pull'),
            );
          }
        }
        continue;
      }
      const numbers =
        event.kind === 'head' && event.headSha
          ? await this.pulls.numbersAtHeadForSystem(
              organizationId,
              event.githubRepoId,
              event.headSha,
            )
          : event.numbers;
      const delay = refreshDelayMs(event.moved ?? 'checks');
      for (const number of numbers) {
        await this.jobs.refresh(organizationId, event.githubRepoId, number, delay);
      }
    }
  }
}
