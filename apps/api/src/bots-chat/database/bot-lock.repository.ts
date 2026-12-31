import type { EntityManager } from 'typeorm';
import type { BotTurnEntity } from '../domain/turns/bot-turn.entity';

/**
 * Locks the bot's row for the rest of the transaction: the one lock a send
 * and the end of a turn take turns on, so only one of them decides which
 * turn is due, and that two goals set at once take, so the later sees the other. `FOR NO KEY UPDATE` leaves the bot's turns free to reference
 * it. Whether the bot is still there.
 */
export async function lockBot(
  manager: EntityManager,
  owner: Pick<BotTurnEntity, 'organizationId' | 'botId'>,
): Promise<boolean> {
  const bot: unknown[] = await manager.query(
    `SELECT id FROM bot WHERE "organizationId" = $1 AND id = $2 FOR NO KEY UPDATE`,
    [owner.organizationId, owner.botId],
  );
  return bot.length > 0;
}
