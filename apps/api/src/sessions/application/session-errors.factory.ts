import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { SessionErrors } from '../domain/sessions.errors';

const { classes, raise } = namedCatalogErrors('Session', SessionErrors);

/**
 * The named classes of the `SessionErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const SessionNotFoundError = classes.NOT_FOUND;
export const SessionNoActiveOrganizationError = classes.NO_ACTIVE_ORGANIZATION;
export const SessionCheckoutNotFoundError = classes.CHECKOUT_NOT_FOUND;
export const SessionCheckoutAlreadyPresentError = classes.CHECKOUT_ALREADY_PRESENT;
export const SessionAlreadyResolvedError = classes.ALREADY_RESOLVED;
export const SessionProjectArchivedError = classes.PROJECT_ARCHIVED;
export const SessionCheckoutNamesExhaustedError = classes.CHECKOUT_NAMES_EXHAUSTED;
export const SessionAttachTicketUnavailableError = classes.ATTACH_TICKET_UNAVAILABLE;
export const SessionTooManyRepositoriesError = classes.TOO_MANY_REPOSITORIES;
export const SessionUnsupportedFileError = classes.UNSUPPORTED_FILE;
export const SessionFileMissingError = classes.FILE_MISSING;
export const SessionHostOfflineError = classes.HOST_OFFLINE;
export const SessionHostCannotTakeFileError = classes.HOST_CANNOT_TAKE_FILE;
export const SessionAttachmentNotFoundError = classes.ATTACHMENT_NOT_FOUND;
export const SessionTooManyAttachmentsError = classes.TOO_MANY_ATTACHMENTS;
export const SessionShareNotFoundError = classes.SHARE_NOT_FOUND;
export const SessionShareSignInRequiredError = classes.SHARE_SIGN_IN_REQUIRED;
export const SessionShareNotInvitedError = classes.SHARE_NOT_INVITED;
export const SessionFoldersUnsupportedByRunnerError = classes.FOLDERS_UNSUPPORTED_BY_RUNNER;
export const SessionFoldersHostOfflineError = classes.FOLDERS_HOST_OFFLINE;
export const SessionFoldersTimedOutError = classes.FOLDERS_TIMED_OUT;
export const SessionDecisionStaleError = classes.DECISION_STALE;
export const SessionDecisionHostOfflineError = classes.DECISION_HOST_OFFLINE;
export const SessionPreviewsNotConfiguredError = classes.PREVIEWS_NOT_CONFIGURED;
export const SessionAgentNotAtPromptError = classes.AGENT_NOT_AT_PROMPT;
export const SessionCloudTaskTooLongError = classes.CLOUD_TASK_TOO_LONG;
export const SessionCloudFileNotFoundError = classes.CLOUD_FILE_NOT_FOUND;
export const SessionTerminalPatternInvalidError = classes.TERMINAL_PATTERN_INVALID;
export const SessionTerminalWatchesFullError = classes.TERMINAL_WATCHES_FULL;
export const SessionTranscriptCursorInvalidError = classes.TRANSCRIPT_CURSOR_INVALID;
export const SessionCloudFollowUpNotLauncherError = classes.CLOUD_FOLLOW_UP_NOT_LAUNCHER;
export const SessionCloudFollowUpUnconfirmedError = classes.CLOUD_FOLLOW_UP_UNCONFIRMED;
export const SessionNotFailedError = classes.NOT_FAILED;
export const SessionCloudChatSessionNotFoundError = classes.CLOUD_CHAT_SESSION_NOT_FOUND;
export const SessionNoCloudChatError = classes.NO_CLOUD_CHAT;
export const SessionWindowsUnsupportedByRunnerError = classes.WINDOWS_UNSUPPORTED_BY_RUNNER;
export const SessionWindowIsAgentError = classes.WINDOW_IS_AGENT;
export const SessionWindowNotFoundError = classes.WINDOW_NOT_FOUND;
export const SessionWindowRefusedError = classes.WINDOW_REFUSED;
export const SessionWindowAgentUnsupportedByRunnerError =
  classes.WINDOW_AGENT_UNSUPPORTED_BY_RUNNER;
export const SessionHostPreferencesOfflineError = classes.HOST_PREFERENCES_OFFLINE;
export const SessionHostPreferencesUnsupportedError = classes.HOST_PREFERENCES_UNSUPPORTED;
export const SessionHostPreferencesTimedOutError = classes.HOST_PREFERENCES_TIMED_OUT;
export const SessionHostPreferencesRefusedError = classes.HOST_PREFERENCES_REFUSED;
export const SessionChildTooDeepError = classes.CHILD_TOO_DEEP;
export const SessionTooManyChildrenError = classes.TOO_MANY_CHILDREN;
export const SessionParentNotRunningError = classes.PARENT_NOT_RUNNING;
export const SessionFileTooLargeError = classes.FILE_TOO_LARGE;

/** The error of an entry chosen while running, as the same class a direct throw uses. */
export const sessionErrorOf = raise;
