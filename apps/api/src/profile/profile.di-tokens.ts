export const USER_SETTINGS_REPOSITORY = Symbol('USER_SETTINGS_REPOSITORY');

/** One switch of the settings, read by the module that tells the hosts (`ClaudeRemoteControlLookupPort`). */
export const CLAUDE_REMOTE_CONTROL_LOOKUP = Symbol('CLAUDE_REMOTE_CONTROL_LOOKUP');

/** Read-only view of Better Auth's `session` table (`SessionReaderPort`). */
export const SESSION_READER = Symbol('SESSION_READER');

export const AVATAR_STORAGE = Symbol('AVATAR_STORAGE');

export const PROFILE_AUTH = Symbol('PROFILE_AUTH');

export const LOCALE_RESOLVER = Symbol('LOCALE_RESOLVER');
