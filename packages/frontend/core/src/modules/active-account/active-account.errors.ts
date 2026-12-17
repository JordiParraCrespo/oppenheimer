import type { ErrorDefinition } from '../core/errors';

export const ActiveAccountErrors = {
  LIST_FAILED: {
    code: 'ACCOUNTS_CLIENT_001',
    message: 'Failed to list the accounts signed in on this device',
  },
  SIGN_OUT_FAILED: {
    code: 'ACCOUNTS_CLIENT_002',
    message: 'Failed to sign the account out of this device',
  },
  SIGN_OUT_ALL_FAILED: {
    code: 'ACCOUNTS_CLIENT_003',
    message: 'Failed to sign every account out of this device',
  },
} as const satisfies Record<string, ErrorDefinition>;

/** The API's answer to a request naming an account with no live session on this device. */
export const ACCOUNT_NOT_SIGNED_IN_CODE = 'AUTH_003';
