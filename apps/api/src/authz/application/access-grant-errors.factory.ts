import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { AccessGrantErrors } from '../domain/access-grant.errors';

const { classes } = namedCatalogErrors('AccessGrant', AccessGrantErrors);

/**
 * The named classes of the `AccessGrantErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const AccessGrantNotFoundError = classes.NOT_FOUND;
export const AccessGrantNotGrantableError = classes.NOT_GRANTABLE;
export const AccessGrantPrincipalOutsideOrganizationError = classes.PRINCIPAL_OUTSIDE_ORGANIZATION;
