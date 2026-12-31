import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotAuthor, BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { BotSkillEntity } from '../domain/skills/bot-skill.entity';

export type BotSkillInsertOutcome = 'inserted' | 'full' | 'taken' | 'missing';
export type BotSkillSaveOutcome = 'saved' | 'taken' | 'missing' | 'changed';

export interface BotSkillRepositoryPort {
  /** A bot's skills, by name, archived ones included (Settings lists them with Restore). */
  findAll(scope: AccessScope, botId: BotId): Promise<BotSkillEntity[]>;
  /** The ones in use, for a turn the worker runs in the bot's workspace: archived ones are left out. */
  findAllForTurn(organizationId: OrganizationId, botId: BotId): Promise<BotSkillEntity[]>;
  findOneById(scope: AccessScope, botId: BotId, skillId: string): Promise<Option<BotSkillEntity>>;
  findOneByName(scope: AccessScope, botId: BotId, name: string): Promise<Option<BotSkillEntity>>;
  /**
   * The skill, unless the bot already keeps `max` (counted under a lock on the
   * bot's row, so two adds at once cannot both take the last place) or has one
   * of that name. `missing` when the bot is gone.
   */
  insert(skill: BotSkillEntity, max: number): Promise<BotSkillInsertOutcome>;
  /**
   * Write what the skill's edits changed; the rest keeps what a concurrent edit
   * wrote. `taken` when a rename meets another skill's name.
   */
  save(
    skill: BotSkillEntity,
    /**
     * Write only if the row still holds this body and author (and pin, when
     * given), and, with `unusedSince`, has not been used at or after that
     * instant: what a writer that read it unattended (the skill review, the
     * curator) decided on. Otherwise nothing is written and the answer is
     * `changed`.
     */
    expected?: { body: string; source: BotAuthor; pinned?: boolean; unusedSince?: Date },
  ): Promise<BotSkillSaveOutcome>;
  /**
   * Notes that the skill of that name was used at `at` (`use_skill` read it,
   * a slash command ran it): what the curator reads as unused. Never moves
   * it back in time, and is not an edit (`updatedAt` stays).
   */
  markUsed(organizationId: OrganizationId, botId: BotId, name: string, at: Date): Promise<void>;
  delete(skill: BotSkillEntity): Promise<void>;
}
