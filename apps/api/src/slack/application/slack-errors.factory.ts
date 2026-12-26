import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { SlackErrors } from '../domain/slack.errors';

const { classes } = namedCatalogErrors('Slack', SlackErrors);

/**
 * The named classes of the `SlackErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const SlackAccountNotFoundError = classes.ACCOUNT_NOT_FOUND;
export const SlackNoActiveOrganizationError = classes.NO_ACTIVE_ORGANIZATION;
export const SlackNotConfiguredError = classes.NOT_CONFIGURED;
export const SlackTokenRefusedError = classes.TOKEN_REFUSED;
export const SlackAppTakenError = classes.APP_TAKEN;
export const SlackUnavailableError = classes.UNAVAILABLE;
export const SlackSignatureInvalidError = classes.SIGNATURE_INVALID;
export const SlackRateLimitedError = classes.RATE_LIMITED;
