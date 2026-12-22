import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { InboxErrors } from '../domain/inbox.errors';

const { classes } = namedCatalogErrors('Inbox', InboxErrors);

/**
 * The named classes of the `InboxErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const InboxInvalidItemKeyError = classes.INVALID_ITEM_KEY;
export const InboxSnoozeNotInFutureError = classes.SNOOZE_NOT_IN_FUTURE;
export const InboxMarkNotFoundError = classes.MARK_NOT_FOUND;
export const InboxReportNotFoundError = classes.REPORT_NOT_FOUND;
export const InboxReportAlreadyAnsweredError = classes.REPORT_ALREADY_ANSWERED;
export const InboxTooManyReportImagesError = classes.TOO_MANY_REPORT_IMAGES;
export const InboxReportImageTooLargeError = classes.REPORT_IMAGE_TOO_LARGE;
export const InboxReportImageTypeUnsupportedError = classes.REPORT_IMAGE_TYPE_UNSUPPORTED;
