import { namedErrorClass } from '@oppenheimer/backend-core';
import { UserErrors } from '../domain/user.errors';

const userErrorClass = (key: keyof typeof UserErrors) =>
  namedErrorClass('User', key, UserErrors[key]);

/**
 * The named classes of the `UserErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const UserNotFoundError = userErrorClass('NOT_FOUND');
export const UserUsernameTakenError = userErrorClass('USERNAME_TAKEN');
export const UserDeleteConfirmationMismatchError = userErrorClass('DELETE_CONFIRMATION_MISMATCH');
