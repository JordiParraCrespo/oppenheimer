import type { SaveBotMemoryDto } from '@oppenheimer/shared';
import type { BotActor } from '../bot.types';
import { BotMemoryFactEntity } from './bot-memory-fact.entity';

/** What a save of the memory's document writes. */
export interface MemoryWrites {
  added: BotMemoryFactEntity[];
  edited: BotMemoryFactEntity[];
  removed: string[];
}

/** Every fact a save names: the ones it changes, adds or removes. */
export function factsNamedBy(save: SaveBotMemoryDto): string[] {
  return [...save.changed, ...save.added, ...save.removed].map((line) => line.id);
}

/**
 * What a save of the memory's document does to the facts as they are now
 * (`kept`, those of `factsNamedBy` the bot still keeps). It names the facts
 * that stand in its way instead (`conflicts`): one it changes that was changed
 * or forgotten since the person read it, or one it removes that says something
 * else now. A fact that already reads as asked is left alone and one already
 * gone needs no removing, so the same save sent again finds nothing to do.
 */
export function memoryWritesOf(
  save: SaveBotMemoryDto,
  kept: readonly BotMemoryFactEntity[],
  by: { organizationId: string; botId: string; actor: BotActor },
): MemoryWrites | { conflicts: string[] } {
  const factOf = new Map(kept.map((fact) => [fact.id, fact]));
  const conflicts: string[] = [];
  const writes: MemoryWrites = { added: [], edited: [], removed: [] };

  for (const { id, content, tier, seenAt } of save.changed) {
    const fact = factOf.get(id);
    if (fact && saysAlready(fact, { content, tier })) continue;
    if (!fact || !isAsRead(fact, seenAt)) conflicts.push(id);
    else writes.edited.push(rewritten(fact, { content, tier }, by.actor));
  }
  for (const { id, content, tier } of save.added) {
    const fact = factOf.get(id);
    // Added by this same save before, whose answer the person never got.
    if (!fact) writes.added.push(BotMemoryFactEntity.createNew({ ...by, id, content, tier }));
    else if (!saysAlready(fact, { content, tier })) {
      writes.edited.push(rewritten(fact, { content, tier }, by.actor));
    }
  }
  for (const { id, seenAt } of save.removed) {
    const fact = factOf.get(id);
    if (!fact) continue;
    if (isAsRead(fact, seenAt)) writes.removed.push(id);
    else conflicts.push(id);
  }
  return conflicts.length > 0 ? { conflicts } : writes;
}

type MemoryLine = Pick<BotMemoryFactEntity, 'content' | 'tier'>;

function saysAlready(fact: BotMemoryFactEntity, line: MemoryLine): boolean {
  return fact.content === line.content && fact.tier === line.tier;
}

function isAsRead(fact: BotMemoryFactEntity, seenAt: string): boolean {
  return fact.updatedAt.getTime() === new Date(seenAt).getTime();
}

/** Only a fact given new words becomes the person's; one moved to the other part stays whose it was. */
function rewritten(
  fact: BotMemoryFactEntity,
  { content, tier }: MemoryLine,
  actor: BotActor,
): BotMemoryFactEntity {
  fact.edit(content === fact.content ? { tier } : { content, tier }, actor);
  return fact;
}
