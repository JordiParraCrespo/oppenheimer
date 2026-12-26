import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { ApiTokenErrors } from '../domain/api-token.errors';

const { classes } = namedCatalogErrors('ApiToken', ApiTokenErrors);

/**
 * The named classes of the `ApiTokenErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const ApiTokenNotFoundError = classes.NOT_FOUND;
export const ApiTokenScopesExceedGranterError = classes.SCOPES_EXCEED_GRANTER;
export const ApiTokenIpNotAllowedError = classes.IP_NOT_ALLOWED;
export const ApiTokenNotAMemberError = classes.NOT_A_MEMBER;
export const ApiTokenLimitReachedError = classes.LIMIT_REACHED;
