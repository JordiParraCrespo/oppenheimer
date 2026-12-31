import { Inject, Injectable } from '@nestjs/common';
import { type AccessScope, requireTenant } from '@oppenheimer/backend-authz';
import type { KeysetCursor, KeysetPage } from '@oppenheimer/backend-ddd';
import type {
  CountedPullRequest,
  WorkspaceRepository,
} from '../../github/application/pull-requests/pull-request-access.port';
import type {
  SessionEnding,
  SessionPullActivityReader,
} from '../../sessions/database/session-pull-activity.repository.port';
import { SESSION_PULL_ACTIVITY_READER } from '../../sessions/sessions.di-tokens';
import type { CiFindingRepositoryPort } from '../database/ci-finding.repository.port';
import type {
  ReviewSessionRepositoryPort,
  ReviewSessionStart,
} from '../database/review-session.repository.port';
import type { CiFindingEntity } from '../domain/ci-finding.entity';
import {
  type AgentFunnel,
  type AnalyticsWindow,
  agentFunnelOf,
  type CiDiagnosisTally,
  KEPT_LATEST,
  type SessionEndingFact,
} from '../domain/pull-request-analytics.policy';
import { CI_FINDING_REPOSITORY, REVIEW_SESSION_REPOSITORY } from '../pull-requests.di-tokens';

/** How many review sessions one batch reads, newest first; the walk reads every batch. */
const REVIEW_BATCH = 500;

/** What Oppenheimer keeps over a period and its repositories, before it is drawn. */
export interface KeptAnalyticsFacts {
  tallies: readonly CiDiagnosisTally[];
  latestFindings: readonly CiFindingEntity[];
  repositories: readonly WorkspaceRepository[];
  funnel: AgentFunnel;
  reviews: readonly ReviewSessionStart[];
  endings: readonly SessionEndingFact[];
}

type KeptRows = Awaited<ReturnType<KeptAnalyticsResolver['read']>>;

/**
 * What the GitHub tab adds from Oppenheimer's own rows, over the same
 * repositories and period as GitHub's answers: the CI diagnoses, the pull
 * requests sessions followed (read through the sessions module's port, from
 * their logs), and the review sessions with their sessions' stops. The
 * follows' fate is the closed read's, so the answer is composed once that
 * read is in.
 */
@Injectable()
export class KeptAnalyticsResolver {
  constructor(
    @Inject(CI_FINDING_REPOSITORY)
    private readonly findings: CiFindingRepositoryPort,
    @Inject(REVIEW_SESSION_REPOSITORY)
    private readonly reviews: ReviewSessionRepositoryPort,
    @Inject(SESSION_PULL_ACTIVITY_READER)
    private readonly sessions: SessionPullActivityReader,
  ) {}

  /** A period over no repository: nothing kept was read, and nothing measured. */
  empty(): KeptAnalyticsFacts {
    return {
      tallies: [],
      latestFindings: [],
      repositories: [],
      funnel: { followed: 0, merged: 0, closed: 0, notClosed: 0, mergedShare: null },
      reviews: [],
      endings: [],
    };
  }

  /** The stops are read by the review sessions each batch named, batch by batch. */
  async read(
    scope: AccessScope,
    window: AnalyticsWindow,
    repositories: readonly WorkspaceRepository[],
  ) {
    requireTenant(scope);
    const { organizationId } = scope;
    const span = {
      from: window.from,
      to: window.to,
      githubRepoIds: [
        ...new Set(repositories.map((repository) => String(repository.githubRepoId))),
      ],
    };
    const [tallies, latestFindings, followed, reviews] = await Promise.all([
      this.findings.tallyIn(scope, span),
      this.findings.latestIn(scope, span, KEPT_LATEST),
      this.sessions.followedPulls({
        organizationId,
        from: span.from,
        to: span.to,
        githubRepoIds: [...new Set(repositories.map((repository) => repository.githubRepoId))],
      }),
      this.everyReview(scope, span),
    ]);
    return { tallies, latestFindings, followed, ...reviews };
  }

  /**
   * Every review session started in the span, newest first, with its
   * session's stops: read a batch at a time, so the figures count them all
   * and no single read holds more than a batch of ids.
   */
  private async everyReview(
    scope: AccessScope,
    span: { from: Date; to: Date; githubRepoIds: readonly string[] },
  ) {
    requireTenant(scope);
    const { organizationId } = scope;
    const reviews: ReviewSessionStart[] = [];
    const endings: SessionEnding[] = [];
    let after: KeysetCursor | null = null;
    do {
      const batch: KeysetPage<ReviewSessionStart> = await this.reviews.startedIn(scope, span, {
        limit: REVIEW_BATCH,
        after,
      });
      const ids = batch.items.map((review) => review.sessionId);
      const [stops, starts] = await Promise.all([
        this.sessions.endings(organizationId, ids),
        this.sessions.starts(organizationId, ids),
      ]);
      // A review is timed from its session's creation, not from the link row,
      // which is written only once the session was created and named: a stop
      // in between would otherwise fall before the start and leave it open.
      const startOf = new Map(starts.map((start) => [start.sessionId, start.createdAt]));
      for (const review of batch.items) {
        reviews.push({ ...review, createdAt: startOf.get(review.sessionId) ?? review.createdAt });
      }
      endings.push(...stops);
      after = batch.next;
    } while (after);
    return { reviews, endings };
  }

  answer(
    rows: KeptRows,
    repositories: readonly WorkspaceRepository[],
    closed: readonly CountedPullRequest[],
  ): KeptAnalyticsFacts {
    return {
      tallies: rows.tallies,
      latestFindings: rows.latestFindings,
      repositories,
      funnel: agentFunnelOf(rows.followed, closed),
      reviews: rows.reviews,
      endings: rows.endings,
    };
  }
}
