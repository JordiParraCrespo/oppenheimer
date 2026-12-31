import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { BotErrors } from '../domain/bots.errors';

const { classes } = namedCatalogErrors('Bot', BotErrors);

/**
 * The named classes of the `BotErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const BotNotFoundError = classes.NOT_FOUND;
export const BotGroupNotFoundError = classes.GROUP_NOT_FOUND;
export const BotGroupNameTakenError = classes.GROUP_NAME_TAKEN;
export const BotDocumentNotFoundError = classes.DOCUMENT_NOT_FOUND;
export const BotDocumentConflictError = classes.DOCUMENT_CONFLICT;
export const BotRevisionNotFoundError = classes.REVISION_NOT_FOUND;
export const BotMemoryFactNotFoundError = classes.MEMORY_FACT_NOT_FOUND;
export const BotMemoryFullError = classes.MEMORY_FULL;
export const BotMemoryConflictError = classes.MEMORY_CONFLICT;
export const BotModelUnsupportedError = classes.MODEL_UNSUPPORTED;
export const BotProvidersNotConfiguredError = classes.PROVIDERS_NOT_CONFIGURED;
export const BotProviderNotFoundError = classes.PROVIDER_NOT_FOUND;
export const BotProviderKeyMissingError = classes.PROVIDER_KEY_MISSING;
export const BotChatgptSignInOnlyError = classes.CHATGPT_SIGN_IN_ONLY;
export const BotChatgptLoginExpiredError = classes.CHATGPT_LOGIN_EXPIRED;
export const BotChatgptUnreachableError = classes.CHATGPT_UNREACHABLE;
export const BotChatgptRefreshingError = classes.CHATGPT_REFRESHING;
export const BotDefaultProviderKeyMissingError = classes.DEFAULT_PROVIDER_KEY_MISSING;
export const BotSkillNotFoundError = classes.SKILL_NOT_FOUND;
export const BotSkillNameTakenError = classes.SKILL_NAME_TAKEN;
export const BotSkillConflictError = classes.SKILL_CONFLICT;
export const BotSkillsFullError = classes.SKILLS_FULL;
export const BotProviderKeysFullError = classes.PROVIDER_KEYS_FULL;
export const BotProviderKeyNotFoundError = classes.PROVIDER_KEY_NOT_FOUND;
export const BotHomeUnreachableError = classes.HOME_UNREACHABLE;
export const BotHomeFileNotFoundError = classes.HOME_FILE_NOT_FOUND;
export const BotHomeNotReadableError = classes.HOME_NOT_READABLE;
export const BotAnswersOnTelegramError = classes.ANSWERS_ON_TELEGRAM;
export const BotAnswersOnWhatsappError = classes.ANSWERS_ON_WHATSAPP;
export const BotChatgptRateLimitedError = classes.CHATGPT_RATE_LIMITED;
