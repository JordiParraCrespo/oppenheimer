import { namedErrorClass } from '@oppenheimer/backend-core';
import { GithubErrors } from '../domain/github.errors';

const githubErrorClass = (key: keyof typeof GithubErrors) =>
  namedErrorClass('Github', key, GithubErrors[key]);

/**
 * The named classes of the `GithubErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const GithubInstallationNotFoundError = githubErrorClass('INSTALLATION_NOT_FOUND');
export const GithubAppNotConfiguredError = githubErrorClass('APP_NOT_CONFIGURED');
export const GithubInstallationAlreadyConnectedError = githubErrorClass(
  'INSTALLATION_ALREADY_CONNECTED',
);
export const GithubInstallationNotClaimableError = githubErrorClass('INSTALLATION_NOT_CLAIMABLE');
export const GithubAuthorizationCodeRejectedError = githubErrorClass('AUTHORIZATION_CODE_REJECTED');
export const GithubNoActiveOrganizationError = githubErrorClass('NO_ACTIVE_ORGANIZATION');
export const GithubWebhookSignatureInvalidError = githubErrorClass('WEBHOOK_SIGNATURE_INVALID');
export const GithubInstallationSuspendedError = githubErrorClass('INSTALLATION_SUSPENDED');
export const GithubUpstreamFailedError = githubErrorClass('UPSTREAM_FAILED');
export const GithubRepositoryNotInInstallationError = githubErrorClass(
  'REPOSITORY_NOT_IN_INSTALLATION',
);
export const GithubInstallStateRejectedError = githubErrorClass('INSTALL_STATE_REJECTED');
export const GithubUserNotConnectedError = githubErrorClass('USER_NOT_CONNECTED');
export const GithubPullRequestNotFoundError = githubErrorClass('PULL_REQUEST_NOT_FOUND');
export const GithubMergeRefusedError = githubErrorClass('MERGE_REFUSED');
export const GithubRateLimitedError = githubErrorClass('RATE_LIMITED');
export const GithubIssueNotFoundError = githubErrorClass('ISSUE_NOT_FOUND');
export const GithubTokenNotFoundError = githubErrorClass('TOKEN_NOT_FOUND');
export const GithubTokenLabelTakenError = githubErrorClass('TOKEN_LABEL_TAKEN');
export const GithubTokensNotConfiguredError = githubErrorClass('TOKENS_NOT_CONFIGURED');
export const GithubNoTokenForRepositoryError = githubErrorClass('NO_TOKEN_FOR_REPOSITORY');
