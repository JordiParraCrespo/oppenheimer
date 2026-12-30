import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { SessionErrors } from '../../../domain/sessions.errors';

const { classes, raise } = namedCatalogErrors('Session', SessionErrors);

/** The named classes of the `SessionErrors` entries that asking a host raises. */
export const SessionFoldersUnsupportedByRunnerError = classes.FOLDERS_UNSUPPORTED_BY_RUNNER;
export const SessionFoldersHostOfflineError = classes.FOLDERS_HOST_OFFLINE;
export const SessionFoldersTimedOutError = classes.FOLDERS_TIMED_OUT;
export const SessionHostPreferencesOfflineError = classes.HOST_PREFERENCES_OFFLINE;
export const SessionHostPreferencesUnsupportedError = classes.HOST_PREFERENCES_UNSUPPORTED;
export const SessionHostPreferencesTimedOutError = classes.HOST_PREFERENCES_TIMED_OUT;
export const SessionHostPreferencesRefusedError = classes.HOST_PREFERENCES_REFUSED;

/** The error of an entry chosen while running, as the same class a direct throw uses. */
export const hostAccessErrorOf = raise;
