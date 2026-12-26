import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { AutomationErrors } from '../domain/automations.errors';

const { classes } = namedCatalogErrors('Automation', AutomationErrors);

/**
 * The named classes of the `AutomationErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const AutomationNotFoundError = classes.NOT_FOUND;
export const AutomationVersionConflictError = classes.VERSION_CONFLICT;
export const AutomationAgentUnsupportedError = classes.AGENT_UNSUPPORTED;
export const AutomationTriggerNeverFiresError = classes.TRIGGER_NEVER_FIRES;
export const AutomationProjectUnavailableError = classes.PROJECT_UNAVAILABLE;
export const AutomationRunNotFoundError = classes.RUN_NOT_FOUND;
export const AutomationMailAccountUnavailableError = classes.MAIL_ACCOUNT_UNAVAILABLE;
export const AutomationWebhookNotFoundError = classes.WEBHOOK_NOT_FOUND;
export const AutomationWebhookSignatureInvalidError = classes.WEBHOOK_SIGNATURE_INVALID;
export const AutomationWebhookBodyTooLargeError = classes.WEBHOOK_BODY_TOO_LARGE;
export const AutomationWebhookRoutinePausedError = classes.WEBHOOK_ROUTINE_PAUSED;
export const AutomationWebhookTriggerMissingError = classes.WEBHOOK_TRIGGER_MISSING;
export const AutomationWebhookSigningUnavailableError = classes.WEBHOOK_SIGNING_UNAVAILABLE;
export const AutomationSlackChannelUnavailableError = classes.SLACK_CHANNEL_UNAVAILABLE;
