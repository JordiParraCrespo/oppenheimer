import type { SessionId } from '@oppenheimer/shared';

/**
 * What a command that talks to a host answers with.
 *
 * The id of the session it changed, and `hints`: what the control plane could not
 * do for this request — `host_offline` when the command was recorded but no link
 * exists, so the work is owed. `settled` says the opposite: nothing is. The controller reads the session back with
 * `FindSessionQuery`, as every command does; `hints` rides beside the id because
 * no query can read it back. It is about this request, not a log entry: "we could
 * not reach the host just now" is not part of the session's history.
 */
export interface SessionCommandResult {
  sessionId: SessionId;
  hints: string[];
  /** Whether it is over already, with nothing for a host to answer. */
  settled?: true;
  /**
   * The log entry this request recorded, when it recorded one before acting
   * (a prompt claimed, a decision answered): what followed it is the
   * agent's answer, so a reader can start right after it.
   */
  seq?: number;
}
