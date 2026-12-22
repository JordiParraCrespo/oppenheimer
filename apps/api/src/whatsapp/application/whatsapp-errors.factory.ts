import { namedErrorClass } from '@oppenheimer/backend-core';
import { WhatsappErrors } from '../domain/whatsapp.errors';

const whatsappErrorClass = (key: keyof typeof WhatsappErrors) =>
  namedErrorClass('Whatsapp', key, WhatsappErrors[key]);

/**
 * The named classes of the `WhatsappErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const WhatsappAccountNotFoundError = whatsappErrorClass('ACCOUNT_NOT_FOUND');
export const WhatsappNoActiveOrganizationError = whatsappErrorClass('NO_ACTIVE_ORGANIZATION');
export const WhatsappAccountLimitReachedError = whatsappErrorClass('ACCOUNT_LIMIT_REACHED');
export const WhatsappHostOfflineError = whatsappErrorClass('HOST_OFFLINE');
export const WhatsappHostUnsupportedError = whatsappErrorClass('HOST_UNSUPPORTED');
export const WhatsappHostTakenError = whatsappErrorClass('HOST_TAKEN');
export const WhatsappNotConnectedError = whatsappErrorClass('NOT_CONNECTED');
export const WhatsappSendFailedError = whatsappErrorClass('SEND_FAILED');
export const WhatsappSendLimitReachedError = whatsappErrorClass('SEND_LIMIT_REACHED');
export const WhatsappChatNotFoundError = whatsappErrorClass('CHAT_NOT_FOUND');
export const WhatsappOwnerCodeInvalidError = whatsappErrorClass('OWNER_CODE_INVALID');
export const WhatsappOwnerCodeNoneError = whatsappErrorClass('OWNER_CODE_NONE');
export const WhatsappOwnerNumberInvalidError = whatsappErrorClass('OWNER_NUMBER_INVALID');
export const WhatsappOwnerCodeLockedError = whatsappErrorClass('OWNER_CODE_LOCKED');
export const WhatsappOwnerNotConfirmedError = whatsappErrorClass('OWNER_NOT_CONFIRMED');
export const WhatsappGrantNotFoundError = whatsappErrorClass('GRANT_NOT_FOUND');
export const WhatsappChatNotGrantableError = whatsappErrorClass('CHAT_NOT_GRANTABLE');
export const WhatsappGrantLimitReachedError = whatsappErrorClass('GRANT_LIMIT_REACHED');
export const WhatsappChatUnansweredError = whatsappErrorClass('CHAT_UNANSWERED');
export const WhatsappChatStoppedError = whatsappErrorClass('CHAT_STOPPED');
export const WhatsappOwnerMovedError = whatsappErrorClass('OWNER_MOVED');
