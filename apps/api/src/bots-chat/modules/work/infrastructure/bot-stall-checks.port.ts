import type { BotId, SessionId } from '@oppenheimer/shared';
import type { LookState } from '../domain/sessions/bot-session-look.policy';

/** One task a bot handed a session, owed its stall check. */
export interface StallCheck {
  subscriptionId: string;
  botId: BotId;
  sessionId: SessionId;
  /** The task handed off. */
  turn: number;
  /** Which check of the task, from 1. */
  check: number;
  /** What the looks so far saw (`LookState`); none on a check queued before they carried it. */
  look: LookState | null;
}

/**
 * Owes a hand-off a check at `at`, durably: the check runs once the time
 * comes, across a restart.
 */
export interface BotStallChecksPort {
  schedule(check: StallCheck, at: Date, correlationId: string | null): Promise<void>;
}
