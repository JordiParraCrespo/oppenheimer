import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { AuthErrors } from '../domain/auth.errors';

const { classes } = namedCatalogErrors('Auth', AuthErrors);

/**
 * The named classes of the `AuthErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const AuthUnauthenticatedError = classes.UNAUTHENTICATED;
export const AuthForbiddenError = classes.FORBIDDEN;
export const AuthAccountNotSignedInError = classes.ACCOUNT_NOT_SIGNED_IN;
export const AuthAccountInvalidError = classes.ACCOUNT_INVALID;
export const AuthAccountMismatchError = classes.ACCOUNT_MISMATCH;
export const AuthRouteHasNoPolicyError = classes.ROUTE_HAS_NO_POLICY;
export const AuthRouteOrganizationInvalidError = classes.ROUTE_ORGANIZATION_INVALID;
export const AuthRouteOrganizationMissingError = classes.ROUTE_ORGANIZATION_MISSING;
export const AuthInvalidCredentialError = classes.INVALID_CREDENTIAL;
export const AuthInsufficientScopeError = classes.INSUFFICIENT_SCOPE;
export const AuthEndpointNotTokenAccessibleError = classes.ENDPOINT_NOT_TOKEN_ACCESSIBLE;
export const AuthOrganizationOutOfScopeError = classes.ORGANIZATION_OUT_OF_SCOPE;
export const AuthEmailVerificationRequiredError = classes.EMAIL_VERIFICATION_REQUIRED;
