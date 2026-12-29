import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { UserErrors } from '../domain/user.errors';

const { classes } = namedCatalogErrors('User', UserErrors);

/**
 * The named classes of the `UserErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const UserNotFoundError = classes.NOT_FOUND;
export const UserUsernameTakenError = classes.USERNAME_TAKEN;
export const UserHeldElsewhereError = classes.HELD_ELSEWHERE;
export const UserSuperadminProtectedError = classes.SUPERADMIN_PROTECTED;
export const UserDeleteConfirmationMismatchError = classes.DELETE_CONFIRMATION_MISMATCH;
