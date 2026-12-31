import type { AccessScope } from '@oppenheimer/backend-authz';
import type { MergeMethod, UserId } from '@oppenheimer/shared';
import type { InstallationPullRequestAddress, ReviewSubmission } from './pull-request-access.port';

/**
 * What the Pull requests area does to a pull request on GitHub. Writes go
 * through the caller's own GitHub user token, so what GitHub records is what
 * that person did. With no user token a write is `GITHUB_012`, never somebody
 * else's. Each takes an address the App reaches, as
 * `appAddressOf` (`domain/repository-address.policy.ts`) narrows one.
 */
export interface PullRequestWritePort {
  submitReview(
    scope: AccessScope,
    userId: UserId,
    address: InstallationPullRequestAddress,
    review: ReviewSubmission,
  ): Promise<void>;
  addComment(
    scope: AccessScope,
    userId: UserId,
    address: InstallationPullRequestAddress,
    comment: { path: string; line: number; side: 'LEFT' | 'RIGHT'; body: string },
  ): Promise<void>;
  /**
   * Merges the head the caller last saw; GitHub's refusal is `GITHUB_014`.
   * With `expectedHead`, a head that has moved on since is `GITHUB_014` too,
   * and GitHub is not asked.
   */
  merge(
    scope: AccessScope,
    userId: UserId,
    address: InstallationPullRequestAddress,
    method: MergeMethod,
    expectedHead?: string,
  ): Promise<void>;
  /** Asks GitHub to merge it, in the caller's name, once what it requires passes; false when GitHub will not. */
  enableAutoMerge(
    scope: AccessScope,
    userId: UserId,
    address: InstallationPullRequestAddress,
    method: MergeMethod,
  ): Promise<boolean>;
}
