import type { ErrorDefinition } from '@oppenheimer/backend-ddd/domain';

export const UserErrors = {
  NOT_FOUND: {
    code: 'USER_001',
    message: 'User not found',
    httpStatus: 404,
  },
  /**
   * Usernames are unique across accounts and somebody else holds this one.
   * The unique constraint decides; the repository reports its violation as
   * this rather than a 500.
   */
  USERNAME_TAKEN: {
    code: 'USER_002',
    message: 'That username is already taken',
    httpStatus: 409,
  },
  /**
   * Deleting your own account is confirmed by typing its email address;
   * what was typed was something else.
   */
  DELETE_CONFIRMATION_MISMATCH: {
    code: 'USER_003',
    message: 'The confirmation does not match your email address',
    httpStatus: 400,
  },
  /**
   * Sessions the person started or that ran on their host, or GitHub
   * installations they connected, stay in a workspace somebody else owns, and
   * those rows name the account.
   */
  HELD_ELSEWHERE: {
    code: 'USER_004',
    message: 'The account still has sessions or a GitHub connection in a workspace that stays',
    httpStatus: 409,
  },
  SUPERADMIN_PROTECTED: {
    code: 'USER_005',
    message: 'Only a superadmin can change a superadmin’s account',
    httpStatus: 403,
  },
} as const satisfies Record<string, ErrorDefinition>;
