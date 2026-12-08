import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type {
  CountedPullRequest,
  WorkspaceRepository,
} from '../../github/application/pull-request-access.port';
import type { SessionPullActivityReader } from '../../sessions/database/session-pull-activity.repository.port';
import { SESSION_PULL_ACTIVITY_READER } from '../../sessions/sessions.di-tokens';
import type { CiFindingRepositoryPort } from '../database/ci-finding.repository.port';
import type { ReviewSessionRepositoryPort } from '../database/review-session.repository.port';
import { type AnalyticsWindow, agentFunnelOf } from '../domain/pull-request-analytics.policy';
import {
  KEPT_LATEST,
  type KeptPullRequestAnalytics,
  PullRequestKeptAnalyticsMapper,
} from '../pull-request-kept-analytics.mapper';
import { CI_FINDING_REPOSITORY, REVIEW_SESSION_REPOSITORY } from '../pull-requests.di-tokens';

/** How many review sessions one read measures, newest first; past it the answer says so. */
const REVIEW_READ_LIMIT = 500;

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
    private readonly mapper: PullRequestKeptAnalyticsMapper,
  ) {}

  empty(): KeptPullRequestAnalytics {
    return this.mapper.toEmpty();
  }

  /** The stops are read second, by the review sessions the first read named, and only those measured. */
  async read(
    scope: AccessScope,
    window: AnalyticsWindow,
    repositories: readonly WorkspaceRepository[],
  ) {
    const organizationId = scope.organizationId as string;
    const span = {
      from: window.from,
      to: window.to,
      githubRepoIds: [
        ...new Set(repositories.map((repository) => String(repository.githubRepoId))),
      ],
    };
    const [tallies, latestFindings, followed, started] = await Promise.all([
      this.findings.tallyIn(scope, span),
      this.findings.latestIn(scope, span, KEPT_LATEST),
      this.sessions.followedPulls({
        organizationId,
        from: span.from,
        to: span.to,
        githubRepoIds: [...new Set(repositories.map((repository) => repository.githubRepoId))],
      }),
      this.reviews.startedIn(scope, span, REVIEW_READ_LIMIT + 1),
    ]);
    const linked = started.slice(0, REVIEW_READ_LIMIT);
    const ids = linked.map((review) => review.sessionId);
    const [endings, starts] = await Promise.all([
      this.sessions.endings(organizationId, ids),
      this.sessions.starts(organizationId, ids),
    ]);
    // A review is timed from its session's creation, not from the link row,
    // which is written only once the session was created and named: a stop
    // in between would otherwise fall before the start and leave it open.
    const startOf = new Map(starts.map((start) => [start.sessionId, start.createdAt]));
    const reviews = linked.map((review) => ({
      ...review,
      createdAt: startOf.get(review.sessionId) ?? review.createdAt,
    }));
    return {
      tallies,
      latestFindings,
      followed,
      reviews,
      endings,
      reviewsComplete: started.length <= REVIEW_READ_LIMIT,
    };
  }

  answer(
    rows: KeptRows,
    repositories: readonly WorkspaceRepository[],
    closed: readonly CountedPullRequest[],
  ): KeptPullRequestAnalytics {
    return this.mapper.toKept({
      ...rows,
      repositories,
      funnel: agentFunnelOf(rows.followed, closed),
    });
  }
}
