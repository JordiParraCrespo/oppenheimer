import type { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';

/** What queueing a wake's turn ended in. */
export type BotWakeTurnOutcome = 'queued' | 'existing' | 'missing';

/** Queues the turn that news of a bot's work opens. */
export interface BotWakeTurnsPort {
  /**
   * Queues the turn once, by its `sourceKey`, and says so on the bot's stream.
   * `existing`, and nothing said, when a delivery before this one queued it;
   * `missing` when the bot is gone.
   */
  queue(
    turn: BotTurnEntity,
    opening: BotMessageEntity,
    correlationId: string | null,
  ): Promise<BotWakeTurnOutcome>;
}
