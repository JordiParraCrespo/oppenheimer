import { Injectable } from '@nestjs/common';
import type { WorkspaceRepository } from '../../github/application/pull-requests/pull-request-access.port';
import { installationIdOf } from '../../github/domain/repository-address.policy';
import type { KeptAnalyticsFacts } from '../application/kept-analytics.resolver';
import type { ReviewSessionStart } from '../database/review-session.repository.port';
import type { CiFindingEntity } from '../domain/ci-finding.entity';
import {
  type CiDiagnosisTally,
  ciSummaryOf,
  KEPT_LATEST,
  type ReviewSessionSummary,
  reviewSessionSummaryOf,
  type SessionEndingFact,
} from '../domain/pull-request-analytics.policy';
import type {
  AnalyticsCiDto,
  AnalyticsReviewSessionsDto,
  PullRequestAnalyticsResponseDto,
} from './pull-request-analytics.response.dto';

/** How many checks the CI panel names; the rest are counted. */
const CI_CHECKS_SHOWN = 8;

export type KeptPullRequestAnalytics = Pick<
  PullRequestAnalyticsResponseDto,
  'ci' | 'agentFunnel' | 'reviewSessions'
>;

/**
 * The GitHub tab's figures from what Oppenheimer keeps rather than what
 * GitHub answers: the CI diagnoses, the pull requests sessions followed, and
 * the review sessions.
 */
@Injectable()
export class PullRequestKeptAnalyticsResponseMapper {
  toResponse(input: KeptAnalyticsFacts): KeptPullRequestAnalytics {
    return {
      ci: this.toCi(input.tallies, input.latestFindings, input.repositories),
      agentFunnel: input.funnel,
      reviewSessions: this.toReviewSessions(input.reviews, input.endings),
    };
  }

  private toCi(
    tallies: readonly CiDiagnosisTally[],
    latest: readonly CiFindingEntity[],
    repositories: readonly WorkspaceRepository[],
  ): AnalyticsCiDto {
    const summary = ciSummaryOf(tallies);
    // A finding names its repository by GitHub's id; the link and the name are
    // the watched repository's, which every finding read here is on.
    const byId = new Map(repositories.map((repository) => [repository.githubRepoId, repository]));
    return {
      diagnosed: summary.diagnosed,
      flaky: summary.flaky,
      flakyShare: summary.flakyShare,
      checks: summary.checks.slice(0, CI_CHECKS_SHOWN),
      checkCount: summary.checks.length,
      relations: summary.relations,
      latest: latest.flatMap((finding) => {
        const repository = byId.get(finding.githubRepoId);
        if (!repository) return [];
        return [
          {
            installationId: installationIdOf(repository),
            githubRepoId: finding.githubRepoId,
            repository: repository.fullName,
            number: finding.number,
            check: finding.check,
            rootCause: finding.rootCause,
            flake: finding.flake,
            relation: finding.relation,
            createdAt: finding.createdAt.toISOString(),
          },
        ];
      }),
    };
  }

  private toReviewSessions(
    reviews: readonly ReviewSessionStart[],
    endings: readonly SessionEndingFact[],
  ): AnalyticsReviewSessionsDto {
    const { summary, hours } = reviewSessionSummaryOf(
      reviews.map((review) => ({ sessionId: review.sessionId, startedAt: review.createdAt })),
      endings,
    );
    return {
      ...(summary satisfies ReviewSessionSummary),
      latest: reviews.slice(0, KEPT_LATEST).map((review) => ({
        sessionId: review.sessionId,
        installationId: review.installationId,
        githubRepoId: review.githubRepoId,
        number: review.number,
        repository: review.repository,
        title: review.title,
        createdAt: review.createdAt.toISOString(),
        hours: hours.get(review.sessionId) ?? null,
      })),
    };
  }
}
