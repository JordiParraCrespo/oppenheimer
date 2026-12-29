/**
 * `SESSION_DISPATCH` sends a session's work to a host: a relay adapter of this
 * module's own, over the runner link `links/` holds. The other direction is the
 * published surface `relay/` calls: `RECORD_SESSION_EVENTS` with a runner's
 * batch, `SESSION_LOOKUP` to redeem an attach ticket or a credential ask,
 * `SESSION_RECONCILIATION` with a runner's hello, and `SESSION_SPAWN` with its
 * ask for a child. `SESSION_USAGE_READER` is the weekly turn usage other modules read (Plan's Stats), bound to a
 * `SessionUsageReader`.
 */
export const WORK_SESSION_REPOSITORY = Symbol('WORK_SESSION_REPOSITORY');
export const SESSION_DISPATCH = Symbol('SESSION_DISPATCH');
/** The folder picker's listing of a host's directories, asked over the runner link. */
export const HOST_FOLDERS = Symbol('HOST_FOLDERS');
/** The Terminal tab's listing, opening and closing of a session's shells, asked over the runner link. */
export const SESSION_WINDOWS = Symbol('SESSION_WINDOWS');
/** What a session's checkouts changed, read off its host over the runner link for the Review. */
export const SESSION_CHANGES = Symbol('SESSION_CHANGES');
/** A shared file's preview, asked of the session's host over the runner link. */
export const SESSION_SHARED_FILES = Symbol('SESSION_SHARED_FILES');
/** A page of a session's conversation, asked of the session's host over the runner link. */
export const SESSION_TRANSCRIPT = Symbol('SESSION_TRANSCRIPT');
/** A reply sent to a Claude Code cloud session from a host (`cloud.reply`), over the runner link. */
export const CLOUD_SESSION_REPLY = Symbol('CLOUD_SESSION_REPLY');
/** A bot's command run on a host by its runner (`host.exec`), over the runner link. */
export const HOST_EXEC = Symbol('HOST_EXEC');
export const HOST_COMPUTER = Symbol('HOST_COMPUTER');
export const HOST_BROWSER = Symbol('HOST_BROWSER');
/** A bot typing into a blank terminal and reading it back (`terminal.drive`), over the runner link. */
export const SESSION_TERMINAL = Symbol('SESSION_TERMINAL');
export const RECORD_SESSION_EVENTS = Symbol('RECORD_SESSION_EVENTS');
export const SESSION_LOOKUP = Symbol('SESSION_LOOKUP');
export const SESSION_RECONCILIATION = Symbol('SESSION_RECONCILIATION');
/** A child a session's agent asks its host for (`session.spawn`); `relay/` calls it. */
export const SESSION_SPAWN = Symbol('SESSION_SPAWN');
export const SESSION_SHARE_REPOSITORY = Symbol('SESSION_SHARE_REPOSITORY');
export const SESSION_USAGE_READER = Symbol('SESSION_USAGE_READER');
/** What sessions measured, for Analytics (`SessionAnalyticsReader`). */
export const SESSION_ANALYTICS_READER = Symbol('SESSION_ANALYTICS_READER');
/** What sessions' logs say about pull requests, for Analytics' GitHub tab (`SessionPullActivityReader`). */
export const SESSION_PULL_ACTIVITY_READER = Symbol('SESSION_PULL_ACTIVITY_READER');
/** Where a cloud session's first-task files are kept and linked from (`CloudFilesPort`). */
export const CLOUD_FILES = Symbol('CLOUD_FILES');
/** A session's terminal watches (`session_terminal_watch`). */
export const SESSION_TERMINAL_WATCH_REPOSITORY = Symbol('SESSION_TERMINAL_WATCH_REPOSITORY');
/** Where a wake for a session's own agent waits for its time (`SessionWakesPort`). */
export const SESSION_WAKES = Symbol('SESSION_WAKES');
/** Schedules the unattended check for a quiet live session (`SessionIdleChecksPort`). */
export const SESSION_IDLE_CHECKS = Symbol('SESSION_IDLE_CHECKS');
/**
 * The deployment's unattended threshold in minutes (`sessions.unattendedAfterMinutes`,
 * `SESSION_UNATTENDED_AFTER_MINUTES`): a number, read from config once, here.
 */
export const SESSION_UNATTENDED_AFTER_MINUTES = Symbol('SESSION_UNATTENDED_AFTER_MINUTES');
/** People's mutes on sessions (`session_mute`, `SessionMuteRepositoryPort`). */
export const SESSION_MUTE_REPOSITORY = Symbol('SESSION_MUTE_REPOSITORY');
/** Records throttled human terminal input against a session's activity clock (`SessionInteractionPort`). */
export const SESSION_INTERACTION = Symbol('SESSION_INTERACTION');
/** A Claude Code cloud session's transcript lines and waiting replies (`session_cloud_line`, `session_cloud_reply`). */
export const SESSION_CLOUD_CHAT_REPOSITORY = Symbol('SESSION_CLOUD_CHAT_REPOSITORY');

/** What runners meter of sessions (`SessionMeterRepositoryPort`). */
export const SESSION_METER_REPOSITORY = Symbol('SESSION_METER_REPOSITORY');

/** A person's time on sessions, from their console (`SessionAttentionRepositoryPort`). */
export const SESSION_ATTENTION_REPOSITORY = Symbol('SESSION_ATTENTION_REPOSITORY');
/** The session a request acts on, in the caller's scope: what this module's submodules ask. */
export const SESSION_LOADER = Symbol('SESSION_LOADER');
/** Mints an attach ticket, for the submodules that hand one out. */
export const ATTACH_TICKET_ISSUER = Symbol('ATTACH_TICKET_ISSUER');
