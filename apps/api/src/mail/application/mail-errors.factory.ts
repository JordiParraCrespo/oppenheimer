import { namedErrorClass } from '@oppenheimer/backend-core';
import { MailErrors } from '../domain/mail.errors';

const mailErrorClass = (key: keyof typeof MailErrors) =>
  namedErrorClass('Mail', key, MailErrors[key]);

/**
 * The named classes of the `MailErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const MailGmailNotConnectedError = mailErrorClass('GMAIL_NOT_CONNECTED');
export const MailGmailAccountLimitReachedError = mailErrorClass('GMAIL_ACCOUNT_LIMIT_REACHED');
export const MailGmailNotConfiguredError = mailErrorClass('GMAIL_NOT_CONFIGURED');
export const MailGmailStateRejectedError = mailErrorClass('GMAIL_STATE_REJECTED');
export const MailGmailGrantRefusedError = mailErrorClass('GMAIL_GRANT_REFUSED');
export const MailGmailUnavailableError = mailErrorClass('GMAIL_UNAVAILABLE');
export const MailGmailItemNotFoundError = mailErrorClass('GMAIL_ITEM_NOT_FOUND');
export const MailRecipientsRefusedError = mailErrorClass('RECIPIENTS_REFUSED');
export const MailDailyLimitReachedError = mailErrorClass('DAILY_LIMIT_REACHED');
export const MailMessageTooLargeError = mailErrorClass('MESSAGE_TOO_LARGE');
export const MailAliasNotFoundError = mailErrorClass('ALIAS_NOT_FOUND');
export const MailDraftChangedError = mailErrorClass('DRAFT_CHANGED');
export const MailSendUnconfirmedError = mailErrorClass('SEND_UNCONFIRMED');
export const MailScheduleTimeRefusedError = mailErrorClass('SCHEDULE_TIME_REFUSED');
export const MailScheduledNotFoundError = mailErrorClass('SCHEDULED_NOT_FOUND');
export const MailScheduleFilesRefusedError = mailErrorClass('SCHEDULE_FILES_REFUSED');
