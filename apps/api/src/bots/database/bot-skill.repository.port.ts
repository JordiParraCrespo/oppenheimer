import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotAuthor } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { BotSkillEntity } from '../domain/bot-skill.entity';

export interface BotSkillRepositoryPort {
  /** A bot's skills, by name, archived ones included (Settings lists them with Restore). */
  findAll(scope: AccessScope, botId: string): Promise<BotSkillEntity[]>;
  /** The ones in use, for a turn the worker runs in the bot's workspace: archived ones are left out. */
  findAllForTurn(organizationId: string, botId: string): Promise<BotSkillEntity[]>;
  findOneById(scope: AccessScope, botId: string, skillId: string): Promise<Option<BotSkillEntity>>;
  findOneByName(scope: AccessScope, botId: string, name: string): Promise<Option<BotSkillEntity>>;
  /**
   * The skill, unless the bot already keeps `max` in use (archived ones do not
   * count; counted under a lock on the bot's row, so two adds at once cannot both take the last place) or has one
   * of that name. `missing` when the bot is gone.
   */
  insert(skill: BotSkillEntity, max: number): Promise<'inserted' | 'full' | 'taken' | 'missing'>;
  /**
   * Writes a change; `taken` when a rename meets another skill's name.
   * `expected` writes it only while the row still holds what
   * an unattended writer read (the skill review, the curator), else `missing`.
   * `restoring` checks the cap again, under the bot's lock: an archived skill
   * brought back counts toward it, and `full` means no place is free.
   */
  save(
    skill: BotSkillEntity,
    expected?: SkillExpectation,
    restoring?: { max: number },
  ): Promise<'saved' | 'taken' | 'missing' | 'full'>;
  /**
   * Notes that the skill of that name was used at `at` (`use_skill` read it,
   * a slash command ran it): what the curator reads as unused. Never moves
   * it back in time, and is not an edit (`updatedAt` stays).
   */
  markUsed(
    organizationId: string,
    botId: string,
    name: string,
    at: Date,
    /** The person ran it as `/<name>`: it is never archived as unused. */
    byCommand?: boolean,
  ): Promise<void>;
  delete(skill: BotSkillEntity): Promise<void>;
}

/**
 * What an unattended writer read of a skill: its body and author always,
 * and, when given, whether it was pinned and its last use (null for none).
 */
export interface SkillExpectation {
  body: string;
  source: BotAuthor;
  pinned?: boolean;
  lastUsedAt?: Date | null;
}
