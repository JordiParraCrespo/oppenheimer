import type { SessionInteractionSource } from '../domain/session-log-entry.factory';
import type { WorkSessionEntity } from '../domain/work-session.entity';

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

  /** Notes throttled conversation activity on an already-loaded live session. */
  recordActivity(
    session: WorkSessionEntity,
    source: SessionInteractionSource,
    windowMs?: number,
  ): Promise<void>;
}
