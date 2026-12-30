import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { WhatsappErrors } from '../domain/whatsapp.errors';

const { classes } = namedCatalogErrors('Whatsapp', WhatsappErrors);

/**
 * The named classes of the `WhatsappErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const WhatsappAccountNotFoundError = classes.ACCOUNT_NOT_FOUND;
export const WhatsappNoActiveOrganizationError = classes.NO_ACTIVE_ORGANIZATION;
export const WhatsappAccountLimitReachedError = classes.ACCOUNT_LIMIT_REACHED;
export const WhatsappHostOfflineError = classes.HOST_OFFLINE;
export const WhatsappHostUnsupportedError = classes.HOST_UNSUPPORTED;
export const WhatsappHostTakenError = classes.HOST_TAKEN;
export const WhatsappNotConnectedError = classes.NOT_CONNECTED;
export const WhatsappSendFailedError = classes.SEND_FAILED;
export const WhatsappSendLimitReachedError = classes.SEND_LIMIT_REACHED;
export const WhatsappChatNotFoundError = classes.CHAT_NOT_FOUND;
export const WhatsappOwnerCodeInvalidError = classes.OWNER_CODE_INVALID;
export const WhatsappOwnerCodeNoneError = classes.OWNER_CODE_NONE;
export const WhatsappOwnerNumberInvalidError = classes.OWNER_NUMBER_INVALID;
export const WhatsappOwnerCodeLockedError = classes.OWNER_CODE_LOCKED;
export const WhatsappOwnerNotConfirmedError = classes.OWNER_NOT_CONFIRMED;
export const WhatsappGrantNotFoundError = classes.GRANT_NOT_FOUND;
export const WhatsappChatNotGrantableError = classes.CHAT_NOT_GRANTABLE;
export const WhatsappGrantLimitReachedError = classes.GRANT_LIMIT_REACHED;
export const WhatsappChatUnansweredError = classes.CHAT_UNANSWERED;
export const WhatsappChatStoppedError = classes.CHAT_STOPPED;
export const WhatsappOwnerMovedError = classes.OWNER_MOVED;
