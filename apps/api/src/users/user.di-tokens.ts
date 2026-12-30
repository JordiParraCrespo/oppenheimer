export const USER_REPOSITORY = Symbol('USER_REPOSITORY');
/** Reads one account and changes none (`UserLookupPort`). */
export const USER_LOOKUP = Symbol('USER_LOOKUP');

/** Revokes every session an account holds (`AccountSessionsPort`). */
export const ACCOUNT_SESSIONS = Symbol('ACCOUNT_SESSIONS');

/** Whether one person may change another's account (`AccountChangePort`). */
export const ACCOUNT_CHANGE = Symbol('ACCOUNT_CHANGE');
