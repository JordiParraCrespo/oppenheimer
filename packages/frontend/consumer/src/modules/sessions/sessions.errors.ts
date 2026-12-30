import type { ErrorDefinition } from '@oppenheimer/frontend-core/kernel';

/**
 * Client-side fallbacks for the sessions module, used only when the API could
 * not be reached or answered with something that is not a problem document.
 */
export const SessionsErrors = {
  FETCH_LIST_FAILED: {
    code: 'SESSIONS_CLIENT_001',
    message: 'Failed to load sessions',
  },
  FETCH_ONE_FAILED: {
    code: 'SESSIONS_CLIENT_002',
    message: 'Failed to load the session',
  },
  CREATE_FAILED: {
    code: 'SESSIONS_CLIENT_003',
    message: 'Failed to start the session',
  },
  ATTACH_TICKET_FAILED: {
    code: 'SESSIONS_CLIENT_005',
    message: 'Failed to open the terminal',
  },
  FETCH_EVENTS_FAILED: {
    code: 'SESSIONS_CLIENT_006',
    message: "Failed to load the session's progress",
  },
  PASTE_FILE_FAILED: {
    code: 'SESSIONS_CLIENT_007',
    message: 'Failed to give the file to the session',
  },
  RENAME_FAILED: {
    code: 'SESSIONS_CLIENT_008',
    message: 'Failed to rename the session',
  },
  MOVE_FAILED: {
    code: 'SESSIONS_CLIENT_009',
    message: 'Failed to move the session',
  },
  CLOSE_FAILED: {
    code: 'SESSIONS_CLIENT_010',
    message: 'Failed to delete the session',
  },
  UPLOAD_ATTACHMENT_FAILED: {
    code: 'SESSIONS_CLIENT_011',
    message: 'Failed to attach the file',
  },
  RESTART_FAILED: {
    code: 'SESSIONS_CLIENT_013',
    message: 'Failed to restart the session',
  },
  PREPARE_FAILED: {
    code: 'SESSIONS_CLIENT_014',
    message: 'Failed to get the host ready',
  },
  SHARE_LOAD_FAILED: {
    code: 'SESSIONS_CLIENT_015',
    message: 'Failed to load how the session is shared',
  },
  SHARE_FAILED: {
    code: 'SESSIONS_CLIENT_016',
    message: 'Failed to share the session',
  },
  UPDATE_SHARE_FAILED: {
    code: 'SESSIONS_CLIENT_017',
    message: 'Failed to change who the session is shared with',
  },
  SHARED_SESSION_FAILED: {
    code: 'SESSIONS_CLIENT_018',
    message: 'Failed to open the shared session',
  },
  ANSWER_DECISION_FAILED: {
    code: 'SESSIONS_CLIENT_019',
    message: 'Failed to answer the session',
  },
  START_CLOUD_FAILED: {
    code: 'SESSIONS_CLIENT_020',
    message: 'Failed to start the session in the cloud',
  },
  /**
   * The API's own code for a file over the cap, raised here before the
   * upload: a file that would be refused is not worth sending, and the reader
   * sees the same words either way.
   */
  FILE_TOO_LARGE: {
    code: 'SESSIONS_012',
    message: 'That file is too large to give the session',
  },
  PORTS_FAILED: {
    code: 'SESSIONS_CLIENT_020',
    message: "Failed to list the session's ports",
  },
  PREVIEW_FAILED: {
    code: 'SESSIONS_CLIENT_021',
    message: "Failed to open the session's preview",
  },
  RETRY_FAILED: {
    code: 'SESSIONS_CLIENT_022',
    message: 'Failed to try the session again',
  },
  CLOUD_CHAT_FAILED: {
    code: 'SESSIONS_CLIENT_023',
    message: "Failed to read the cloud session's chat",
  },
  CLOUD_REPLY_FAILED: {
    code: 'SESSIONS_CLIENT_024',
    message: 'Failed to send the reply',
  },
  CLOUD_KEY_FAILED: {
    code: 'SESSIONS_CLIENT_025',
    message: "Failed to create the cloud chat's key",
  },
  VISIBILITY_FAILED: {
    code: 'SESSIONS_CLIENT_026',
    message: 'Failed to hide or show the session',
  },
  WINDOWS_FAILED: {
    code: 'SESSIONS_CLIENT_027',
    message: "Failed to list the session's terminals",
  },
  WINDOW_OPEN_FAILED: {
    code: 'SESSIONS_CLIENT_028',
    message: 'Failed to open a terminal in the session',
  },
  WINDOW_CLOSE_FAILED: {
    code: 'SESSIONS_CLIENT_029',
    message: "Failed to close the session's terminal",
  },
  REPORT_ACKNOWLEDGE_FAILED: {
    code: 'SESSIONS_CLIENT_030',
    message: "Failed to mark the session's last turn as read",
  },
  MUTE_FAILED: {
    code: 'SESSIONS_CLIENT_031',
    message: 'Failed to mute or unmute the session',
  },
  ATTENTION_FAILED: {
    code: 'SESSIONS_CLIENT_032',
    message: 'Failed to record the time on the session',
  },
} as const satisfies Record<string, ErrorDefinition>;
