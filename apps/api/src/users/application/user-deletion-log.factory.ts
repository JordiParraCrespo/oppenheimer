import type { UserId } from '@oppenheimer/shared';

/**
 * The structured record of an account's deletion. It names the account by its
 * id: the event also carries the address, which outliving the account in the
 * log would undo the erasure.
 */
export interface UserDeletedLog {
  message: 'User deleted';
  userId: UserId;
}

export function userDeletedLog(fields: { userId: UserId }): UserDeletedLog {
  return { message: 'User deleted', userId: fields.userId };
}
