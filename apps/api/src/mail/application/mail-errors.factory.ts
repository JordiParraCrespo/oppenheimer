import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { MailErrors } from '../domain/mail.errors';

const { classes } = namedCatalogErrors('Mail', MailErrors);

/**
 * The named classes of the `MailErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const MailGmailNotConnectedError = classes.GMAIL_NOT_CONNECTED;
export const MailGmailAccountLimitReachedError = classes.GMAIL_ACCOUNT_LIMIT_REACHED;
export const MailGmailNotConfiguredError = classes.GMAIL_NOT_CONFIGURED;
export const MailGmailStateRejectedError = classes.GMAIL_STATE_REJECTED;
export const MailGmailGrantRefusedError = classes.GMAIL_GRANT_REFUSED;
export const MailGmailUnavailableError = classes.GMAIL_UNAVAILABLE;
export const MailGmailItemNotFoundError = classes.GMAIL_ITEM_NOT_FOUND;
export const MailRecipientsRefusedError = classes.RECIPIENTS_REFUSED;
export const MailDailyLimitReachedError = classes.DAILY_LIMIT_REACHED;
export const MailMessageTooLargeError = classes.MESSAGE_TOO_LARGE;
export const MailAliasNotFoundError = classes.ALIAS_NOT_FOUND;
export const MailDraftChangedError = classes.DRAFT_CHANGED;
export const MailSendUnconfirmedError = classes.SEND_UNCONFIRMED;
export const MailScheduleTimeRefusedError = classes.SCHEDULE_TIME_REFUSED;
export const MailScheduledNotFoundError = classes.SCHEDULED_NOT_FOUND;
export const MailScheduleFilesRefusedError = classes.SCHEDULE_FILES_REFUSED;
export const MailGmailRateLimitedError = classes.GMAIL_RATE_LIMITED;
