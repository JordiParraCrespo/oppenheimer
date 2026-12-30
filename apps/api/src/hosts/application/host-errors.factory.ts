import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { HostErrors } from '../domain/hosts.errors';

const { classes } = namedCatalogErrors('Host', HostErrors);

/**
 * The named classes of the `HostErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const HostNotFoundError = classes.NOT_FOUND;
export const HostPairingTokenNotFoundError = classes.PAIRING_TOKEN_NOT_FOUND;
export const HostPairingTokenRejectedError = classes.PAIRING_TOKEN_REJECTED;
export const HostNotConfiguredError = classes.NOT_CONFIGURED;
export const HostAssertionRejectedError = classes.ASSERTION_REJECTED;
export const HostTooManyPairingTokensError = classes.TOO_MANY_PAIRING_TOKENS;
export const HostFileNotParkedError = classes.FILE_NOT_PARKED;
export const HostOfflineError = classes.OFFLINE;
export const HostChangedConcurrentlyError = classes.CHANGED_CONCURRENTLY;
export const HostDesktopTicketUnavailableError = classes.DESKTOP_TICKET_UNAVAILABLE;
export const HostDiagnosisUnsupportedError = classes.DIAGNOSIS_UNSUPPORTED;
export const HostDiagnosisUnansweredError = classes.DIAGNOSIS_UNANSWERED;
