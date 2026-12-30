import type { ErrorDefinition } from '@oppenheimer/frontend-core/kernel';

export const MailErrors = {
  FETCH_CONNECTIONS_FAILED: {
    code: 'MAIL_CLIENT_001',
    message: 'Failed to load your Gmail accounts',
  },
  CONNECT_FAILED: {
    code: 'MAIL_CLIENT_002',
    message: 'Failed to connect Gmail',
  },
  RENAME_FAILED: {
    code: 'MAIL_CLIENT_003',
    message: 'Failed to rename the Gmail account',
  },
  DISCONNECT_FAILED: {
    code: 'MAIL_CLIENT_004',
    message: 'Failed to disconnect the Gmail account',
  },
  FETCH_SCHEDULED_FAILED: {
    code: 'MAIL_CLIENT_005',
    message: 'Failed to load your scheduled mail',
  },
  CANCEL_SCHEDULED_FAILED: {
    code: 'MAIL_CLIENT_006',
    message: 'Failed to cancel the scheduled mail',
  },
} as const satisfies Record<string, ErrorDefinition>;
