import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { EntityManager } from 'typeorm';

/** A duplicate and the bot it copies, in one workspace. */
export interface BotCopy {
  organizationId: OrganizationId;
  sourceId: string;
  botId: BotId;
}

/**
 * What another module keeps for a bot and copies to its duplicate, written on the
 * duplicate's own transaction so the copy commits whole or not at all. The bots
 * module declares it and writes the bot; the module that owns the rows implements
 * it, through `BotsModule.contributeCopy`, so their columns stay where the tables live.
 */
export interface BotCopyRepositoryPort {
  copyWithin(manager: EntityManager, copy: BotCopy): Promise<void>;
}
