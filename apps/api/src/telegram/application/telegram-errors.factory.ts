import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { TelegramErrors } from '../domain/telegram.errors';

const { classes } = namedCatalogErrors('Telegram', TelegramErrors);

/**
 * The named classes of the `TelegramErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const TelegramAccountNotFoundError = classes.ACCOUNT_NOT_FOUND;
export const TelegramNoActiveOrganizationError = classes.NO_ACTIVE_ORGANIZATION;
export const TelegramAccountLimitReachedError = classes.ACCOUNT_LIMIT_REACHED;
export const TelegramHostOfflineError = classes.HOST_OFFLINE;
export const TelegramHostUnsupportedError = classes.HOST_UNSUPPORTED;
export const TelegramHostTakenError = classes.HOST_TAKEN;
export const TelegramNotConnectedError = classes.NOT_CONNECTED;
export const TelegramSendFailedError = classes.SEND_FAILED;
export const TelegramSendLimitReachedError = classes.SEND_LIMIT_REACHED;
export const TelegramChatNotFoundError = classes.CHAT_NOT_FOUND;
export const TelegramChatUnansweredError = classes.CHAT_UNANSWERED;
