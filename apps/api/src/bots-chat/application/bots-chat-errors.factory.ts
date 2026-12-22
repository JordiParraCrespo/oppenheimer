import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { BotErrors } from '../../bots/domain/bots.errors';

const { classes } = namedCatalogErrors('BotsChat', BotErrors);

/**
 * The named classes of the `BotErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const BotsChatNotFoundError = classes.NOT_FOUND;
export const BotsChatProvidersNotConfiguredError = classes.PROVIDERS_NOT_CONFIGURED;
export const BotsChatProviderKeyMissingError = classes.PROVIDER_KEY_MISSING;
export const BotsChatTurnNotFoundError = classes.TURN_NOT_FOUND;
export const BotsChatApprovalNotFoundError = classes.APPROVAL_NOT_FOUND;
export const BotsChatApprovalDecidedError = classes.APPROVAL_DECIDED;
export const BotsChatConversationBusyError = classes.CONVERSATION_BUSY;
export const BotsChatAttachmentTypeUnsupportedError = classes.ATTACHMENT_TYPE_UNSUPPORTED;
export const BotsChatAttachmentTooLargeError = classes.ATTACHMENT_TOO_LARGE;
export const BotsChatAttachmentNotFoundError = classes.ATTACHMENT_NOT_FOUND;
export const BotsChatAttachmentUnsendableError = classes.ATTACHMENT_UNSENDABLE;
export const BotsChatModelTakesNoImagesError = classes.MODEL_TAKES_NO_IMAGES;
export const BotsChatToolUnknownError = classes.TOOL_UNKNOWN;
export const BotsChatToolPerCallError = classes.TOOL_PER_CALL;
export const BotsChatPermissionRulesFullError = classes.PERMISSION_RULES_FULL;
export const BotsChatPermissionRuleNotFoundError = classes.PERMISSION_RULE_NOT_FOUND;
export const BotsChatToolGrantNotFoundError = classes.TOOL_GRANT_NOT_FOUND;
export const BotsChatToolGrantsFullError = classes.TOOL_GRANTS_FULL;
export const BotsChatQuestionNotFoundError = classes.QUESTION_NOT_FOUND;
export const BotsChatAnswersInvalidError = classes.ANSWERS_INVALID;
export const BotsChatQuestionDecidedError = classes.QUESTION_DECIDED;
export const BotsChatDreamNotFoundError = classes.DREAM_NOT_FOUND;
export const BotsChatMessageNotFoundError = classes.MESSAGE_NOT_FOUND;
export const BotsChatMessageNotReactableError = classes.MESSAGE_NOT_REACTABLE;
export const BotsChatFormNotFoundError = classes.FORM_NOT_FOUND;
export const BotsChatFormValuesInvalidError = classes.FORM_VALUES_INVALID;
export const BotsChatFormDecidedError = classes.FORM_DECIDED;
export const BotsChatFollowUpNotFoundError = classes.FOLLOW_UP_NOT_FOUND;
export const BotsChatWeatherRateLimitedError = classes.WEATHER_RATE_LIMITED;
export const BotsChatPlacesRateLimitedError = classes.PLACES_RATE_LIMITED;
