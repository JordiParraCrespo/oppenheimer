/**
 * The structured record of an account's deletion. It names the account by its
 * id: the event also carries the address, which outliving the account in the
 * log would undo the erasure.
 */
export interface UserDeletedLog {
  message: 'User deleted';
  userId: string;
}

export function userDeletedLog(fields: { userId: string }): UserDeletedLog {
  return { message: 'User deleted', userId: fields.userId };
}
