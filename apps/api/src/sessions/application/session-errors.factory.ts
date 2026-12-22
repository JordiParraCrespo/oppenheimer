import { namedErrorClass } from '@oppenheimer/backend-core';
import { SessionErrors } from '../domain/sessions.errors';

const sessionErrorClass = (key: keyof typeof SessionErrors) =>
  namedErrorClass('Session', key, SessionErrors[key]);

/**
 * The named classes of the `SessionErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const SessionNotFoundError = sessionErrorClass('NOT_FOUND');
export const SessionNoActiveOrganizationError = sessionErrorClass('NO_ACTIVE_ORGANIZATION');
export const SessionCheckoutNotFoundError = sessionErrorClass('CHECKOUT_NOT_FOUND');
export const SessionCheckoutAlreadyPresentError = sessionErrorClass('CHECKOUT_ALREADY_PRESENT');
export const SessionAlreadyResolvedError = sessionErrorClass('ALREADY_RESOLVED');
export const SessionProjectArchivedError = sessionErrorClass('PROJECT_ARCHIVED');
export const SessionCheckoutNamesExhaustedError = sessionErrorClass('CHECKOUT_NAMES_EXHAUSTED');
export const SessionAttachTicketUnavailableError = sessionErrorClass('ATTACH_TICKET_UNAVAILABLE');
export const SessionTooManyRepositoriesError = sessionErrorClass('TOO_MANY_REPOSITORIES');
export const SessionUnsupportedFileError = sessionErrorClass('UNSUPPORTED_FILE');
export const SessionFileMissingError = sessionErrorClass('FILE_MISSING');
export const SessionHostOfflineError = sessionErrorClass('HOST_OFFLINE');
export const SessionHostCannotTakeFileError = sessionErrorClass('HOST_CANNOT_TAKE_FILE');
export const SessionAttachmentNotFoundError = sessionErrorClass('ATTACHMENT_NOT_FOUND');
export const SessionTooManyAttachmentsError = sessionErrorClass('TOO_MANY_ATTACHMENTS');
export const SessionShareNotFoundError = sessionErrorClass('SHARE_NOT_FOUND');
export const SessionShareSignInRequiredError = sessionErrorClass('SHARE_SIGN_IN_REQUIRED');
export const SessionShareNotInvitedError = sessionErrorClass('SHARE_NOT_INVITED');
export const SessionFoldersUnsupportedByRunnerError = sessionErrorClass(
  'FOLDERS_UNSUPPORTED_BY_RUNNER',
);
export const SessionFoldersHostOfflineError = sessionErrorClass('FOLDERS_HOST_OFFLINE');
export const SessionFoldersTimedOutError = sessionErrorClass('FOLDERS_TIMED_OUT');
export const SessionDecisionStaleError = sessionErrorClass('DECISION_STALE');
export const SessionDecisionHostOfflineError = sessionErrorClass('DECISION_HOST_OFFLINE');
export const SessionPreviewsNotConfiguredError = sessionErrorClass('PREVIEWS_NOT_CONFIGURED');
export const SessionAgentNotAtPromptError = sessionErrorClass('AGENT_NOT_AT_PROMPT');
export const SessionCloudTaskTooLongError = sessionErrorClass('CLOUD_TASK_TOO_LONG');
export const SessionCloudFileNotFoundError = sessionErrorClass('CLOUD_FILE_NOT_FOUND');
export const SessionTerminalPatternInvalidError = sessionErrorClass('TERMINAL_PATTERN_INVALID');
export const SessionTerminalWatchesFullError = sessionErrorClass('TERMINAL_WATCHES_FULL');
export const SessionTranscriptCursorInvalidError = sessionErrorClass('TRANSCRIPT_CURSOR_INVALID');
export const SessionCloudFollowUpNotLauncherError = sessionErrorClass(
  'CLOUD_FOLLOW_UP_NOT_LAUNCHER',
);
export const SessionCloudFollowUpUnconfirmedError = sessionErrorClass(
  'CLOUD_FOLLOW_UP_UNCONFIRMED',
);
export const SessionNotFailedError = sessionErrorClass('NOT_FAILED');
export const SessionCloudChatSessionNotFoundError = sessionErrorClass(
  'CLOUD_CHAT_SESSION_NOT_FOUND',
);
export const SessionNoCloudChatError = sessionErrorClass('NO_CLOUD_CHAT');
export const SessionWindowsUnsupportedByRunnerError = sessionErrorClass(
  'WINDOWS_UNSUPPORTED_BY_RUNNER',
);
export const SessionWindowIsAgentError = sessionErrorClass('WINDOW_IS_AGENT');
export const SessionWindowNotFoundError = sessionErrorClass('WINDOW_NOT_FOUND');
export const SessionWindowRefusedError = sessionErrorClass('WINDOW_REFUSED');
export const SessionWindowAgentUnsupportedByRunnerError = sessionErrorClass(
  'WINDOW_AGENT_UNSUPPORTED_BY_RUNNER',
);
export const SessionHostPreferencesOfflineError = sessionErrorClass('HOST_PREFERENCES_OFFLINE');
export const SessionHostPreferencesUnsupportedError = sessionErrorClass(
  'HOST_PREFERENCES_UNSUPPORTED',
);
export const SessionHostPreferencesTimedOutError = sessionErrorClass('HOST_PREFERENCES_TIMED_OUT');
export const SessionHostPreferencesRefusedError = sessionErrorClass('HOST_PREFERENCES_REFUSED');
export const SessionChildTooDeepError = sessionErrorClass('CHILD_TOO_DEEP');
export const SessionTooManyChildrenError = sessionErrorClass('TOO_MANY_CHILDREN');
export const SessionParentNotRunningError = sessionErrorClass('PARENT_NOT_RUNNING');
