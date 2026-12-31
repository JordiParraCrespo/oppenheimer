import type { BotId, OrganizationId, SaveBotMemoryDto } from '@oppenheimer/shared';
import type { MemoryPlacement } from '@oppenheimer/shared/bots';
import type { BotActor } from '../bot.types';
import { BotMemoryFactEntity } from './bot-memory-fact.entity';

/** What a save of the memory's document writes. */
export interface MemoryWrites {
  added: BotMemoryFactEntity[];
  edited: BotMemoryFactEntity[];
  removed: string[];
  /** Where the person put the lines they added or moved. */
  places: MemoryPlacement[];
}

/** Every fact a save names: the ones it changes, adds or removes. */
export function factsNamedBy(save: SaveBotMemoryDto): string[] {
  return [...save.changed, ...save.added, ...save.removed].map((line) => line.id);
}

/**
 * What a save of the memory's document does to the facts as they are now
 * (`kept`, those of `factsNamedBy` the bot still keeps). It names the facts
 * that stand in its way instead (`conflicts`): one it changes or removes that
 * was changed since the person read it, or that the bot does not keep any more.
 * One that is gone may stand there in other words under a new id, as a tidy-up
 * leaves it, so a removal says so too. A fact that already reads as asked is not
 * edited, and only its place changes.
 */
export function memoryWritesOf(
  save: SaveBotMemoryDto,
  kept: readonly BotMemoryFactEntity[],
  by: { organizationId: OrganizationId; botId: BotId; actor: BotActor; now: Date },
): MemoryWrites | { conflicts: string[] } {
  const factOf = new Map(kept.map((fact) => [fact.id, fact]));
  const conflicts: string[] = [];
  const writes: MemoryWrites = { added: [], edited: [], removed: [], places: [] };
  const place = (id: string, after?: string | null) => {
    if (after !== undefined) writes.places.push({ id, after });
  };

  for (const { id, content, tier, seenAt, after } of save.changed) {
    const fact = factOf.get(id);
    if (fact && saysAlready(fact, { content, tier })) {
      if (isAsRead(fact, seenAt)) place(id, after);
      continue;
    }
    if (!fact || !isAsRead(fact, seenAt)) conflicts.push(id);
    else {
      writes.edited.push(edited(fact, { content, tier }, by));
      place(id, after);
    }
  }
  for (const { id, content, tier, after } of save.added) {
    const fact = factOf.get(id);
    if (fact && saysAlready(fact, { content, tier })) continue;
    // One that is there was added by this same save before, whose answer the person never got.
    if (fact && !isAsAdded(fact)) {
      conflicts.push(id);
      continue;
    }
    if (fact) writes.edited.push(edited(fact, { content, tier }, by));
    else
      writes.added.push(
        BotMemoryFactEntity.createNew({
          organizationId: by.organizationId,
          botId: by.botId,
          actor: by.actor,
          id,
          content,
          tier,
        }),
      );
    place(id, after);
  }
  for (const { id, seenAt } of save.removed) {
    const fact = factOf.get(id);
    if (fact && isAsRead(fact, seenAt)) writes.removed.push(id);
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

function isAsAdded(fact: BotMemoryFactEntity): boolean {
  return fact.updatedAt.getTime() === fact.createdAt.getTime();
}

function edited(
  fact: BotMemoryFactEntity,
  line: MemoryLine,
  { actor, now }: { actor: BotActor; now: Date },
): BotMemoryFactEntity {
  fact.edit(line, actor, now);
  return fact;
}
