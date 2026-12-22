import { namedErrorClass } from '@oppenheimer/backend-core';
import { SlackErrors } from '../domain/slack.errors';

const slackErrorClass = (key: keyof typeof SlackErrors) =>
  namedErrorClass('Slack', key, SlackErrors[key]);

/**
 * The named classes of the `SlackErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const SlackAccountNotFoundError = slackErrorClass('ACCOUNT_NOT_FOUND');
export const SlackNoActiveOrganizationError = slackErrorClass('NO_ACTIVE_ORGANIZATION');
export const SlackNotConfiguredError = slackErrorClass('NOT_CONFIGURED');
export const SlackTokenRefusedError = slackErrorClass('TOKEN_REFUSED');
export const SlackAppTakenError = slackErrorClass('APP_TAKEN');
export const SlackUnavailableError = slackErrorClass('UNAVAILABLE');
export const SlackSignatureInvalidError = slackErrorClass('SIGNATURE_INVALID');
