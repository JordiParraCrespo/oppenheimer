import { namedErrorClass } from '@oppenheimer/backend-core';
import { TelegramErrors } from '../domain/telegram.errors';

const telegramErrorClass = (key: keyof typeof TelegramErrors) =>
  namedErrorClass('Telegram', key, TelegramErrors[key]);

/**
 * The named classes of the `TelegramErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const TelegramAccountNotFoundError = telegramErrorClass('ACCOUNT_NOT_FOUND');
export const TelegramNoActiveOrganizationError = telegramErrorClass('NO_ACTIVE_ORGANIZATION');
export const TelegramAccountLimitReachedError = telegramErrorClass('ACCOUNT_LIMIT_REACHED');
export const TelegramHostOfflineError = telegramErrorClass('HOST_OFFLINE');
export const TelegramHostUnsupportedError = telegramErrorClass('HOST_UNSUPPORTED');
export const TelegramHostTakenError = telegramErrorClass('HOST_TAKEN');
export const TelegramNotConnectedError = telegramErrorClass('NOT_CONNECTED');
export const TelegramSendFailedError = telegramErrorClass('SEND_FAILED');
export const TelegramSendLimitReachedError = telegramErrorClass('SEND_LIMIT_REACHED');
export const TelegramChatNotFoundError = telegramErrorClass('CHAT_NOT_FOUND');
export const TelegramChatUnansweredError = telegramErrorClass('CHAT_UNANSWERED');
