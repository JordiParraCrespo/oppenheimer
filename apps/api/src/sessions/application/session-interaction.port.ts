import type { SessionInteractionSource } from '../domain/session-log-entry.factory';

/**
 * Records human or conversation activity against a session's 30-minute idle
 * clock, throttled so terminal keystrokes and streaming cloud chat updates
 * never amplify writes.
 */
export interface SessionInteractionPort {
  /**
   * Notes that a person typed into the session's terminal over the relay.
   * `submitted` is true when the frame carries a newline/CR so submitting a
   * prompt resets an unattended reminder promptly while multi-line pastes stay
   * coalesced.
   */
  recordTerminalInput(sessionId: string, submitted: boolean): Promise<void>;

  /**
   * Notes cloud chat activity (from an outbox-staged `SessionCloudActivityDomainEvent`).
   * When `activityId` is provided (a cloud reply), records unconditionally keyed
   * on that id; otherwise throttles to once per minute.
   */
  recordCloudActivity(
    sessionId: string,
    source: Exclude<SessionInteractionSource, 'terminal'>,
    activityId: string | null,
  ): Promise<void>;
}
