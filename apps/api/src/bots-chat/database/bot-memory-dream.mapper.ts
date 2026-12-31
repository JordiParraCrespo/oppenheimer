import { Injectable } from '@nestjs/common';
import type { StoredDream } from '../domain/memory/bot-dream.policy';
import type { BotMemoryDreamOrmEntity } from './bot-memory-dream.orm-entity';

/** A bot's latest dream: its row, as the domain reads it. */
@Injectable()
export class BotMemoryDreamMapper {
  /** A row's dream; null for a row that only records a try. */
  toDomain(
    record: Pick<
      BotMemoryDreamOrmEntity,
      | 'id'
      | 'organizationId'
      | 'botId'
      | 'factsBefore'
      | 'factsAfter'
      | 'note'
      | 'createdAt'
      | 'undoneAt'
    >,
  ): StoredDream | null {
    if (!record.id || !record.createdAt) return null;
    return {
      id: record.id,
      organizationId: record.organizationId,
      botId: record.botId,
      factsBefore: record.factsBefore ?? 0,
      factsAfter: record.factsAfter ?? 0,
      note: record.note,
      createdAt: new Date(record.createdAt),
      undoneAt: record.undoneAt ? new Date(record.undoneAt) : null,
    };
  }
}
