import type { ErrorDefinition } from '@oppenheimer/frontend-core/kernel';

/**
 * Client-side fallbacks for the hosts module, used only when the API could not
 * be reached or answered with something that is not a problem document.
 */
export const HostsErrors = {
  FETCH_LIST_FAILED: {
    code: 'HOSTS_CLIENT_001',
    message: 'Failed to load hosts',
  },
  PAIR_FAILED: {
    code: 'HOSTS_CLIENT_002',
    message: 'Failed to create the host registration token',
  },
  REMOVE_FAILED: {
    code: 'HOSTS_CLIENT_003',
    message: 'Failed to remove the host',
  },
  RENAME_FAILED: {
    code: 'HOSTS_CLIENT_004',
    message: 'Failed to rename the host',
  },
  FETCH_FOLDERS_FAILED: {
    code: 'HOSTS_CLIENT_005',
    message: 'Failed to list the folders on the host',
  },
  UPDATE_FAILED: {
    code: 'HOSTS_CLIENT_006',
    message: 'Failed to update the runner on the host',
  },
  // HOSTS_CLIENT_007 was the Codex environments listing; retired, not reused.
  SEARCH_FOLDERS_FAILED: {
    code: 'HOSTS_CLIENT_008',
    message: 'Failed to search the folders on the host',
  },
  DESKTOP_TICKET_FAILED: {
    code: 'HOSTS_CLIENT_009',
    message: "Failed to open the host's desktop",
  },
  FETCH_PREFERENCES_FAILED: {
    code: 'HOSTS_CLIENT_010',
    message: "Failed to read the host's settings",
  },
  SAVE_PREFERENCES_FAILED: {
    code: 'HOSTS_CLIENT_011',
    message: "Failed to change the host's settings",
  },
  FETCH_DIAGNOSIS_FAILED: {
    code: 'HOSTS_CLIENT_012',
    message: 'Failed to check the host',
  },
} as const satisfies Record<string, ErrorDefinition>;
