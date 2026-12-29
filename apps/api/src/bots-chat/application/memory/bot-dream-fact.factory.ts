import type { BotMemoryFactEntity } from '../../../bots/domain/memory/bot-memory-fact.entity';
import type { DreamFact } from '../../domain/memory/bot-dream.policy';

/** A fact as the dream reads it. */
export function dreamFactOf(fact: BotMemoryFactEntity): DreamFact {
  return {
    id: fact.id,
    botId: fact.botId,
    content: fact.content,
    tier: fact.tier,
    scope: fact.scope,
    source: fact.source,
    createdAt: fact.createdAt,
    updatedAt: fact.updatedAt,
  };
}
