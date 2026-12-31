/** The one share a session has (`session_share`), by session, by id and by address. */
export const SESSION_SHARE_REPOSITORY = Symbol('SESSION_SHARE_REPOSITORY');
/** Whether a share still admits a guest: what `relay/` asks while their terminal is open. */
export const SESSION_SHARE_ADMISSION = Symbol('SESSION_SHARE_ADMISSION');
