import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { BotRef } from '../../bots/database/bot-chat-state.repository.port';
import type { BotMemoryClearRepositoryPort } from '../../bots/database/bot-memory-clear.repository.port';

/** A cleared memory's latest dream goes with it: undoing it would bring the cleared facts back. */
@Injectable()
export class BotMemoryDreamClearRepository implements BotMemoryClearRepositoryPort {
  async clearWithin(manager: EntityManager, { organizationId, botId }: BotRef): Promise<void> {
    // PK_bot_memory_dream.
    await manager.query(
      `DELETE FROM bot_memory_dream WHERE "organizationId" = $1 AND "botId" = $2`,
      [organizationId, botId],
    );
  }
}
