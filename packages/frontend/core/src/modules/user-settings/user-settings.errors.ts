import type { ErrorDefinition } from '../core/errors';

export const UserSettingsErrors = {
  FETCH_FAILED: {
    code: 'PROFILE_CLIENT_003',
    message: 'Failed to fetch preferences',
  },
  SET_REMOTE_CONTROL_FAILED: {
    code: 'PROFILE_CLIENT_014',
    message: 'Failed to change Show sessions in the Claude app',
  },
  SET_ATTENTION_IDLE_FAILED: {
    code: 'PROFILE_CLIENT_015',
    message: 'Failed to change the idle threshold',
  },
} as const satisfies Record<string, ErrorDefinition>;
