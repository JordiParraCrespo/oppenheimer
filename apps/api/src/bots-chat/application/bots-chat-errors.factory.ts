import { namedErrorClass } from '@oppenheimer/backend-core';
import { BotErrors } from '../../bots/domain/bots.errors';

const botsChatErrorClass = (key: keyof typeof BotErrors) =>
  namedErrorClass('BotsChat', key, BotErrors[key]);

/**
 * The named classes of the `BotErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const BotsChatNotFoundError = botsChatErrorClass('NOT_FOUND');
export const BotsChatProvidersNotConfiguredError = botsChatErrorClass('PROVIDERS_NOT_CONFIGURED');
export const BotsChatProviderKeyMissingError = botsChatErrorClass('PROVIDER_KEY_MISSING');
export const BotsChatTurnNotFoundError = botsChatErrorClass('TURN_NOT_FOUND');
export const BotsChatApprovalNotFoundError = botsChatErrorClass('APPROVAL_NOT_FOUND');
export const BotsChatApprovalDecidedError = botsChatErrorClass('APPROVAL_DECIDED');
export const BotsChatConversationBusyError = botsChatErrorClass('CONVERSATION_BUSY');
export const BotsChatAttachmentTypeUnsupportedError = botsChatErrorClass(
  'ATTACHMENT_TYPE_UNSUPPORTED',
);
export const BotsChatAttachmentTooLargeError = botsChatErrorClass('ATTACHMENT_TOO_LARGE');
export const BotsChatAttachmentNotFoundError = botsChatErrorClass('ATTACHMENT_NOT_FOUND');
export const BotsChatAttachmentUnsendableError = botsChatErrorClass('ATTACHMENT_UNSENDABLE');
export const BotsChatModelTakesNoImagesError = botsChatErrorClass('MODEL_TAKES_NO_IMAGES');
export const BotsChatToolUnknownError = botsChatErrorClass('TOOL_UNKNOWN');
export const BotsChatToolPerCallError = botsChatErrorClass('TOOL_PER_CALL');
export const BotsChatPermissionRulesFullError = botsChatErrorClass('PERMISSION_RULES_FULL');
export const BotsChatPermissionRuleNotFoundError = botsChatErrorClass('PERMISSION_RULE_NOT_FOUND');
export const BotsChatToolGrantNotFoundError = botsChatErrorClass('TOOL_GRANT_NOT_FOUND');
export const BotsChatToolGrantsFullError = botsChatErrorClass('TOOL_GRANTS_FULL');
export const BotsChatQuestionNotFoundError = botsChatErrorClass('QUESTION_NOT_FOUND');
export const BotsChatAnswersInvalidError = botsChatErrorClass('ANSWERS_INVALID');
export const BotsChatQuestionDecidedError = botsChatErrorClass('QUESTION_DECIDED');
export const BotsChatDreamNotFoundError = botsChatErrorClass('DREAM_NOT_FOUND');
export const BotsChatMessageNotFoundError = botsChatErrorClass('MESSAGE_NOT_FOUND');
export const BotsChatMessageNotReactableError = botsChatErrorClass('MESSAGE_NOT_REACTABLE');
export const BotsChatFormNotFoundError = botsChatErrorClass('FORM_NOT_FOUND');
export const BotsChatFormValuesInvalidError = botsChatErrorClass('FORM_VALUES_INVALID');
export const BotsChatFormDecidedError = botsChatErrorClass('FORM_DECIDED');
export const BotsChatFollowUpNotFoundError = botsChatErrorClass('FOLLOW_UP_NOT_FOUND');
