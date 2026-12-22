import { namedErrorClass } from '@oppenheimer/backend-core';
import { ApiTokenErrors } from '../domain/api-token.errors';

const apiTokenErrorClass = (key: keyof typeof ApiTokenErrors) =>
  namedErrorClass('ApiToken', key, ApiTokenErrors[key]);

/**
 * The named classes of the `ApiTokenErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const ApiTokenNotFoundError = apiTokenErrorClass('NOT_FOUND');
export const ApiTokenScopesExceedGranterError = apiTokenErrorClass('SCOPES_EXCEED_GRANTER');
export const ApiTokenIpNotAllowedError = apiTokenErrorClass('IP_NOT_ALLOWED');
export const ApiTokenNotAMemberError = apiTokenErrorClass('NOT_A_MEMBER');
export const ApiTokenLimitReachedError = apiTokenErrorClass('LIMIT_REACHED');
