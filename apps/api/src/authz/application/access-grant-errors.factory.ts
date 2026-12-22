import { namedErrorClass } from '@oppenheimer/backend-core';
import { AccessGrantErrors } from '../domain/access-grant.errors';

const accessGrantErrorClass = (key: keyof typeof AccessGrantErrors) =>
  namedErrorClass('AccessGrant', key, AccessGrantErrors[key]);

/**
 * The named classes of the `AccessGrantErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const AccessGrantNotFoundError = accessGrantErrorClass('NOT_FOUND');
export const AccessGrantNotGrantableError = accessGrantErrorClass('NOT_GRANTABLE');
export const AccessGrantPrincipalOutsideOrganizationError = accessGrantErrorClass(
  'PRINCIPAL_OUTSIDE_ORGANIZATION',
);
