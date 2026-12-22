import { namedErrorClass } from '@oppenheimer/backend-core';
import { InboxErrors } from '../domain/inbox.errors';

const inboxErrorClass = (key: keyof typeof InboxErrors) =>
  namedErrorClass('Inbox', key, InboxErrors[key]);

/**
 * The named classes of the `InboxErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const InboxInvalidItemKeyError = inboxErrorClass('INVALID_ITEM_KEY');
export const InboxSnoozeNotInFutureError = inboxErrorClass('SNOOZE_NOT_IN_FUTURE');
export const InboxMarkNotFoundError = inboxErrorClass('MARK_NOT_FOUND');
export const InboxReportNotFoundError = inboxErrorClass('REPORT_NOT_FOUND');
export const InboxReportAlreadyAnsweredError = inboxErrorClass('REPORT_ALREADY_ANSWERED');
export const InboxTooManyReportImagesError = inboxErrorClass('TOO_MANY_REPORT_IMAGES');
export const InboxReportImageTooLargeError = inboxErrorClass('REPORT_IMAGE_TOO_LARGE');
export const InboxReportImageTypeUnsupportedError = inboxErrorClass(
  'REPORT_IMAGE_TYPE_UNSUPPORTED',
);
