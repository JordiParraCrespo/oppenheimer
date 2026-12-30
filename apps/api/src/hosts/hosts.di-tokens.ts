export const HOST_REPOSITORY = Symbol('HOST_REPOSITORY');
export const HOST_PAIRING_TOKEN_REPOSITORY = Symbol('HOST_PAIRING_TOKEN_REPOSITORY');
export const HOST_ASSERTION = Symbol('HOST_ASSERTION');
export const HOST_ACCESS = Symbol('HOST_ACCESS');
/** Which hosts share a claude.ai account (`HostClaudeAccountsPort`). */
export const HOST_CLAUDE_ACCOUNTS = Symbol('HOST_CLAUDE_ACCOUNTS');
export const HOST_PRESENCE = Symbol('HOST_PRESENCE');
/** Asks a host's runner what is wrong with the host (`HostDiagnosisPort`). */
export const HOST_DIAGNOSIS = Symbol('HOST_DIAGNOSIS');
export const HOST_VITALS = Symbol('HOST_VITALS');
export const HOST_KEY = Symbol('HOST_KEY');
export const HOST_METADATA_REPOSITORY = Symbol('HOST_METADATA_REPOSITORY');
export const IP_GEOLOCATION = Symbol('IP_GEOLOCATION');
/** The pre-`cache:` replay markers; one release only (see `LegacyReplayMarkerPort`). */
export const LEGACY_REPLAY_MARKER = Symbol('LEGACY_REPLAY_MARKER');

/** Sends the account's "Show sessions in the Claude app" to its hosts (`HostRemoteControlPort`). */
export const HOST_REMOTE_CONTROL = Symbol('HOST_REMOTE_CONTROL');
/** Changes what a host lets bots do, and its preferences, on the host itself (`HostSettingsPort`). */
export const HOST_SETTINGS = Symbol('HOST_SETTINGS');
