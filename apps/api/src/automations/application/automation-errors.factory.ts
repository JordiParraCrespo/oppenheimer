import { namedErrorClass } from '@oppenheimer/backend-core';
import { AutomationErrors } from '../domain/automations.errors';

const automationErrorClass = (key: keyof typeof AutomationErrors) =>
  namedErrorClass('Automation', key, AutomationErrors[key]);

/**
 * The named classes of the `AutomationErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const AutomationNotFoundError = automationErrorClass('NOT_FOUND');
export const AutomationVersionConflictError = automationErrorClass('VERSION_CONFLICT');
export const AutomationAgentUnsupportedError = automationErrorClass('AGENT_UNSUPPORTED');
export const AutomationTriggerNeverFiresError = automationErrorClass('TRIGGER_NEVER_FIRES');
export const AutomationProjectUnavailableError = automationErrorClass('PROJECT_UNAVAILABLE');
export const AutomationRunNotFoundError = automationErrorClass('RUN_NOT_FOUND');
export const AutomationMailAccountUnavailableError = automationErrorClass(
  'MAIL_ACCOUNT_UNAVAILABLE',
);
export const AutomationWebhookNotFoundError = automationErrorClass('WEBHOOK_NOT_FOUND');
export const AutomationWebhookSignatureInvalidError = automationErrorClass(
  'WEBHOOK_SIGNATURE_INVALID',
);
export const AutomationWebhookBodyTooLargeError = automationErrorClass('WEBHOOK_BODY_TOO_LARGE');
export const AutomationWebhookRoutinePausedError = automationErrorClass('WEBHOOK_ROUTINE_PAUSED');
export const AutomationWebhookTriggerMissingError = automationErrorClass('WEBHOOK_TRIGGER_MISSING');
export const AutomationWebhookSigningUnavailableError = automationErrorClass(
  'WEBHOOK_SIGNING_UNAVAILABLE',
);
export const AutomationSlackChannelUnavailableError = automationErrorClass(
  'SLACK_CHANNEL_UNAVAILABLE',
);
