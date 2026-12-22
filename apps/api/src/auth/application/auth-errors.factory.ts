import { namedErrorClass } from '@oppenheimer/backend-core';
import { AuthErrors } from '../domain/auth.errors';

const authErrorClass = (key: keyof typeof AuthErrors) =>
  namedErrorClass('Auth', key, AuthErrors[key]);

/**
 * The named classes of the `AuthErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const AuthUnauthenticatedError = authErrorClass('UNAUTHENTICATED');
export const AuthForbiddenError = authErrorClass('FORBIDDEN');
export const AuthAccountNotSignedInError = authErrorClass('ACCOUNT_NOT_SIGNED_IN');
export const AuthAccountInvalidError = authErrorClass('ACCOUNT_INVALID');
export const AuthAccountMismatchError = authErrorClass('ACCOUNT_MISMATCH');
export const AuthRouteHasNoPolicyError = authErrorClass('ROUTE_HAS_NO_POLICY');
export const AuthRouteOrganizationInvalidError = authErrorClass('ROUTE_ORGANIZATION_INVALID');
export const AuthRouteOrganizationMissingError = authErrorClass('ROUTE_ORGANIZATION_MISSING');
export const AuthInvalidCredentialError = authErrorClass('INVALID_CREDENTIAL');
export const AuthInsufficientScopeError = authErrorClass('INSUFFICIENT_SCOPE');
export const AuthEndpointNotTokenAccessibleError = authErrorClass('ENDPOINT_NOT_TOKEN_ACCESSIBLE');
export const AuthOrganizationOutOfScopeError = authErrorClass('ORGANIZATION_OUT_OF_SCOPE');
export const AuthEmailVerificationRequiredError = authErrorClass('EMAIL_VERIFICATION_REQUIRED');
