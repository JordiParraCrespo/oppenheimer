import type { OrganizationId } from '@oppenheimer/shared';
import type {
  PullRequestSnapshot,
  ReadGap,
} from '../../github/application/pull-requests/pull-request-access.port';
import { addressOf, installationIdOf } from '../../github/domain/repository-address.policy';
import type { StoredPullRequest } from '../database/pull-request.repository.port';
import { decideLane } from '../domain/pull-request-lane.policy';
import { checkStateOf, hasConflicts } from '../domain/pull-request-merge.policy';
import { blockerOf } from './merge-facts.factory';

/**
 * What a read of GitHub says of a pull request, with the lane, the blocker
 * and the gaps decided as the live row decides them, so the stored queue
 * and a pull request's own screen never sort one differently.
 */
export function storedPullRequestOf(
  organizationId: OrganizationId,
  snapshot: PullRequestSnapshot,
  syncedAt: Date,
): StoredPullRequest {
  const { pull, repository } = snapshot;
  const decision = decideLane(snapshot.files.value, pull.additions, pull.deletions);
  const gaps: ReadGap[] = [];
  if (snapshot.files.refusal) gaps.push({ what: 'files', refusal: snapshot.files.refusal });
  if (snapshot.checks.refusal) gaps.push({ what: 'checks', refusal: snapshot.checks.refusal });
  if (snapshot.reviews.refusal) gaps.push({ what: 'reviews', refusal: snapshot.reviews.refusal });
  return {
    organizationId,
    address: addressOf(installationIdOf(repository), repository.githubRepoId),
    repository: repository.fullName,
    number: pull.number,
    title: pull.title,
    authorLogin: pull.authorLogin,
    headRef: pull.headRef,
    headSha: pull.headSha,
    draft: pull.draft,
    requestedReviewers: [...pull.requestedReviewers],
    lane: decision.lane,
    laneReason: decision.reason,
    additions: pull.additions,
    deletions: pull.deletions,
    checks: checkStateOf(snapshot.checks.value),
    blocker: blockerOf(snapshot),
    mergeable: !hasConflicts(pull),
    gaps,
    htmlUrl: pull.htmlUrl,
    openedAt: new Date(pull.createdAt),
    githubUpdatedAt: new Date(pull.updatedAt),
    closedAt: pull.state === 'closed' || pull.merged ? syncedAt : null,
    syncedAt,
    readAt: syncedAt,
  };
}
