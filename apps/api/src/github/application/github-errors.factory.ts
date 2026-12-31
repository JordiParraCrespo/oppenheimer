import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { GithubErrors } from '../domain/github.errors';

const { classes, raise } = namedCatalogErrors('Github', GithubErrors);

/**
 * The named classes of the `GithubErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const GithubInstallationNotFoundError = classes.INSTALLATION_NOT_FOUND;
export const GithubAppNotConfiguredError = classes.APP_NOT_CONFIGURED;
export const GithubInstallationAlreadyConnectedError = classes.INSTALLATION_ALREADY_CONNECTED;
export const GithubInstallationNotClaimableError = classes.INSTALLATION_NOT_CLAIMABLE;
export const GithubAuthorizationCodeRejectedError = classes.AUTHORIZATION_CODE_REJECTED;
export const GithubNoActiveOrganizationError = classes.NO_ACTIVE_ORGANIZATION;
export const GithubWebhookSignatureInvalidError = classes.WEBHOOK_SIGNATURE_INVALID;
export const GithubInstallationSuspendedError = classes.INSTALLATION_SUSPENDED;
export const GithubUpstreamFailedError = classes.UPSTREAM_FAILED;
export const GithubRepositoryNotInInstallationError = classes.REPOSITORY_NOT_IN_INSTALLATION;
export const GithubInstallStateRejectedError = classes.INSTALL_STATE_REJECTED;
export const GithubUserNotConnectedError = classes.USER_NOT_CONNECTED;
export const GithubPullRequestNotFoundError = classes.PULL_REQUEST_NOT_FOUND;
export const GithubMergeRefusedError = classes.MERGE_REFUSED;
export const GithubRateLimitedError = classes.RATE_LIMITED;
export const GithubIssueNotFoundError = classes.ISSUE_NOT_FOUND;
export const GithubTokenRefusedError = classes.TOKEN_REFUSED;
export const GithubTokenNotFoundError = classes.TOKEN_NOT_FOUND;
export const GithubTokenLabelTakenError = classes.TOKEN_LABEL_TAKEN;
export const GithubTokensNotConfiguredError = classes.TOKENS_NOT_CONFIGURED;
export const GithubNoTokenForRepositoryError = classes.NO_TOKEN_FOR_REPOSITORY;

/** The error of an entry chosen while running, as the same class a direct throw uses. */
export const githubErrorOf = raise;
