/**
 * `auth` is `@Global`, so what it binds here is the whole application's way of
 * asking these questions. Other modules inject the token and depend on the
 * port beside it — never on the adapter, which is where Better Auth lives.
 */

export const DELEGATED_SESSION = Symbol('DELEGATED_SESSION');

export const CREDENTIAL_SCOPE = Symbol('CREDENTIAL_SCOPE');

export const CREDENTIAL_VERIFIER = Symbol('CREDENTIAL_VERIFIER');

export const CREDENTIAL_OWNER = Symbol('CREDENTIAL_OWNER');

export const CREDENTIAL_ISSUANCE = Symbol('CREDENTIAL_ISSUANCE');

export const ABILITY = Symbol('ABILITY');

/** Deletes an organization's row; bound by `organizations` (`OrganizationErasurePort`). */
export const ORGANIZATION_ERASURE = Symbol('ORGANIZATION_ERASURE');

export const REQUEST_TENANT = Symbol('REQUEST_TENANT');

export const SESSION_CACHE = Symbol('SESSION_CACHE');

/** Which organization a person's sessions have open (`SessionSelectionRepositoryPort`). */
export const SESSION_SELECTION = Symbol('SESSION_SELECTION');

export const OAUTH_GRANT_REPOSITORY = Symbol('OAUTH_GRANT_REPOSITORY');

export const CREDENTIAL_CUTOFF_REPOSITORY = Symbol('CREDENTIAL_CUTOFF_REPOSITORY');

export const AUTH_FAILURE_LIMITER = Symbol('AUTH_FAILURE_LIMITER');

export const DEVICE_ACCOUNTS = Symbol('DEVICE_ACCOUNTS');
