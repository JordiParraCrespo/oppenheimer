import type { SessionId } from '@oppenheimer/shared';
import type { SessionInteractionSource } from '../../domain/session-log-entry.factory';

/**
 * Records human or conversation activity against a session's idle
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
  recordTerminalInput(sessionId: SessionId, submitted: boolean): Promise<void>;

  /**
   * Notes cloud chat activity (from an outbox-staged `SessionCloudActivityDomainEvent`).
   * When `activityId` is provided (a cloud reply), records unconditionally keyed
   * on that id; otherwise throttles to once per minute.
   */
  recordCloudActivity(
    sessionId: SessionId,
    source: Exclude<SessionInteractionSource, 'terminal'>,
    activityId: string | null,
  ): Promise<void>;
}
