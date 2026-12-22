import { namedErrorClass } from '@oppenheimer/backend-core';
import { PullRequestsErrors } from '../domain/pull-requests.errors';

const pullRequestErrorClass = (key: keyof typeof PullRequestsErrors) =>
  namedErrorClass('PullRequest', key, PullRequestsErrors[key]);

/**
 * The named classes of the `PullRequestsErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const PullRequestNoActiveOrganizationError = pullRequestErrorClass('NO_ACTIVE_ORGANIZATION');
export const PullRequestReviewFromForkError = pullRequestErrorClass('REVIEW_FROM_FORK');
export const PullRequestCheckNotFailingError = pullRequestErrorClass('CHECK_NOT_FAILING');
export const PullRequestChecksUnreadableError = pullRequestErrorClass('CHECKS_UNREADABLE');
