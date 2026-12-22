import { namedErrorClass } from '@oppenheimer/backend-core';
import { BotErrors } from '../domain/bots.errors';

const botErrorClass = (key: keyof typeof BotErrors) => namedErrorClass('Bot', key, BotErrors[key]);

/**
 * The named classes of the `BotErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const BotNotFoundError = botErrorClass('NOT_FOUND');
export const BotGroupNotFoundError = botErrorClass('GROUP_NOT_FOUND');
export const BotGroupNameTakenError = botErrorClass('GROUP_NAME_TAKEN');
export const BotDocumentNotFoundError = botErrorClass('DOCUMENT_NOT_FOUND');
export const BotDocumentConflictError = botErrorClass('DOCUMENT_CONFLICT');
export const BotRevisionNotFoundError = botErrorClass('REVISION_NOT_FOUND');
export const BotMemoryFactNotFoundError = botErrorClass('MEMORY_FACT_NOT_FOUND');
export const BotMemoryFullError = botErrorClass('MEMORY_FULL');
export const BotModelUnsupportedError = botErrorClass('MODEL_UNSUPPORTED');
export const BotProvidersNotConfiguredError = botErrorClass('PROVIDERS_NOT_CONFIGURED');
export const BotProviderNotFoundError = botErrorClass('PROVIDER_NOT_FOUND');
export const BotProviderKeyMissingError = botErrorClass('PROVIDER_KEY_MISSING');
export const BotChatgptSignInOnlyError = botErrorClass('CHATGPT_SIGN_IN_ONLY');
export const BotChatgptLoginExpiredError = botErrorClass('CHATGPT_LOGIN_EXPIRED');
export const BotChatgptUnreachableError = botErrorClass('CHATGPT_UNREACHABLE');
export const BotChatgptRefreshingError = botErrorClass('CHATGPT_REFRESHING');
export const BotDefaultProviderKeyMissingError = botErrorClass('DEFAULT_PROVIDER_KEY_MISSING');
export const BotSkillNotFoundError = botErrorClass('SKILL_NOT_FOUND');
export const BotSkillNameTakenError = botErrorClass('SKILL_NAME_TAKEN');
export const BotSkillsFullError = botErrorClass('SKILLS_FULL');
export const BotProviderKeysFullError = botErrorClass('PROVIDER_KEYS_FULL');
export const BotProviderKeyNotFoundError = botErrorClass('PROVIDER_KEY_NOT_FOUND');
export const BotHomeUnreachableError = botErrorClass('HOME_UNREACHABLE');
export const BotHomeFileNotFoundError = botErrorClass('HOME_FILE_NOT_FOUND');
export const BotHomeNotReadableError = botErrorClass('HOME_NOT_READABLE');
export const BotAnswersOnTelegramError = botErrorClass('ANSWERS_ON_TELEGRAM');
export const BotAnswersOnWhatsappError = botErrorClass('ANSWERS_ON_WHATSAPP');
