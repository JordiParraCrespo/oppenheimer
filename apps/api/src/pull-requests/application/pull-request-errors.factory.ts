import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { PullRequestsErrors } from '../domain/pull-requests.errors';

const { classes } = namedCatalogErrors('PullRequest', PullRequestsErrors);

/**
 * The named classes of the `PullRequestsErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const PullRequestNoActiveOrganizationError = classes.NO_ACTIVE_ORGANIZATION;
export const PullRequestReviewFromForkError = classes.REVIEW_FROM_FORK;
export const PullRequestCheckNotFailingError = classes.CHECK_NOT_FAILING;
export const PullRequestChecksUnreadableError = classes.CHECKS_UNREADABLE;
