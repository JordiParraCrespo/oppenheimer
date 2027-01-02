import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { OrganizationId } from '@oppenheimer/shared';
import { PullRequestTouchedDomainEvent } from '../../../github/domain/events/pull-request-touched.domain-event';
import type { PullRequestRepositoryPort } from '../../database/pull-request.repository.port';
import { refreshDelayMs } from '../../domain/pull-request-sync.policy';
import { PULL_REQUEST_REPOSITORY, PULL_REQUEST_SYNC_JOBS } from '../../pull-requests.di-tokens';
import type { PullRequestSyncJobsPort } from '../pull-request-sync-jobs.port';

/** The fields of the event this handler reads, as the outbox delivers them. */
type PullRequestTouched = Pick<
  PullRequestTouchedDomainEvent,
  'githubRepoId' | 'kind' | 'numbers' | 'moved' | 'headSha' | 'updatedAt'
>;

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
 *
 * One pull request that fails does not hold back the rest; its failure is thrown
 * after them, and the outbox delivers the event again. Safe to repeat, and late:
 * a close goes by GitHub's time, and a read asks GitHub what is true now.
 */
@Injectable()
export class PullRequestTouchedDomainEventHandler {
  constructor(
    @Inject(PULL_REQUEST_REPOSITORY)
    private readonly pulls: PullRequestRepositoryPort,
    @Inject(PULL_REQUEST_SYNC_JOBS)
    private readonly jobs: PullRequestSyncJobsPort,
  ) {}

  @OnEvent(PullRequestTouchedDomainEvent.name, { suppressErrors: false })
  async handle(event: PullRequestTouched): Promise<void> {
    const failures: unknown[] = [];
    for (const organizationId of await this.pulls.organizationsTrackingForSystem(
      event.githubRepoId,
    )) {
      try {
        failures.push(...(await this.touchIn(organizationId, event)));
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
  }

  /** Every pull request the event names in one workspace, each tried; answers what failed. */
  private async touchIn(
    organizationId: OrganizationId,
    event: PullRequestTouched,
  ): Promise<unknown[]> {
    const closedAt =
      event.kind === 'closed' && event.updatedAt !== null ? new Date(event.updatedAt) : null;
    const delay = refreshDelayMs(event.moved ?? 'checks');
    const failures: unknown[] = [];
    for (const number of await this.numbersIn(organizationId, event)) {
      try {
        if (closedAt) await this.close(organizationId, event.githubRepoId, number, closedAt);
        else await this.jobs.refresh(organizationId, event.githubRepoId, number, delay);
      } catch (error) {
        failures.push(error);
      }
    }
    return failures;
  }

  private async close(
    organizationId: OrganizationId,
    githubRepoId: number,
    number: number,
    closedAt: Date,
  ): Promise<void> {
    const stored = await this.pulls.close(organizationId, githubRepoId, number, closedAt);
    if (stored) return;
    await this.jobs.refresh(organizationId, githubRepoId, number, refreshDelayMs('pull'));
  }

  private async numbersIn(
    organizationId: OrganizationId,
    { kind, headSha, githubRepoId, numbers }: PullRequestTouched,
  ): Promise<readonly number[]> {
    if (kind !== 'head' || !headSha) return numbers;
    return this.pulls.numbersAtHeadForSystem(organizationId, githubRepoId, headSha);
  }
}
