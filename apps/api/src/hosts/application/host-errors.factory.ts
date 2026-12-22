import { namedErrorClass } from '@oppenheimer/backend-core';
import { HostErrors } from '../domain/hosts.errors';

const hostErrorClass = (key: keyof typeof HostErrors) =>
  namedErrorClass('Host', key, HostErrors[key]);

/**
 * The named classes of the `HostErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const HostNotFoundError = hostErrorClass('NOT_FOUND');
export const HostPairingTokenNotFoundError = hostErrorClass('PAIRING_TOKEN_NOT_FOUND');
export const HostPairingTokenRejectedError = hostErrorClass('PAIRING_TOKEN_REJECTED');
export const HostNotConfiguredError = hostErrorClass('NOT_CONFIGURED');
export const HostAssertionRejectedError = hostErrorClass('ASSERTION_REJECTED');
export const HostTooManyPairingTokensError = hostErrorClass('TOO_MANY_PAIRING_TOKENS');
export const HostFileNotParkedError = hostErrorClass('FILE_NOT_PARKED');
export const HostOfflineError = hostErrorClass('OFFLINE');
export const HostChangedConcurrentlyError = hostErrorClass('CHANGED_CONCURRENTLY');
export const HostDesktopTicketUnavailableError = hostErrorClass('DESKTOP_TICKET_UNAVAILABLE');
