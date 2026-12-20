import type { AccessScope } from '@oppenheimer/backend-authz';
import type { Option } from 'oxide.ts';
import type { BotSkillEntity } from '../domain/bot-skill.entity';
import type { SkillPackageFile } from '../domain/bot-skill-package.policy';
import type { InstalledSkillOrigin } from '../domain/installed-skill.types';

/** What an installed skill carries beside its row: where it came from, and its files' paths and sizes. */
export interface InstalledSkillRecord {
  origin: InstalledSkillOrigin;
  files: { path: string; size: number }[];
}

/** A skill as a write answers it: the row, and its origin and files when it was installed. */
export interface InstalledBotSkill {
  skill: BotSkillEntity;
  /** Null for a skill written here. */
  installed: InstalledSkillRecord | null;
}

export interface BotSkillRepositoryPort {
  /** A bot's skills, by name. */
  findAll(scope: AccessScope, botId: string): Promise<BotSkillEntity[]>;
  /** The same, for a turn the worker runs in the bot's workspace. */
  findAllForTurn(organizationId: string, botId: string): Promise<BotSkillEntity[]>;
  findOneById(scope: AccessScope, botId: string, skillId: string): Promise<Option<BotSkillEntity>>;
  findOneByName(scope: AccessScope, botId: string, name: string): Promise<Option<BotSkillEntity>>;
  /**
   * The skill, unless the bot already keeps `max` (counted under a lock on the
   * bot's row, so two adds at once cannot both take the last place) or has one
   * of that name. `missing` when the bot is gone.
   */
  insert(skill: BotSkillEntity, max: number): Promise<'inserted' | 'full' | 'taken' | 'missing'>;
  /** `taken` when a rename meets another skill's name. */
  save(skill: BotSkillEntity): Promise<'saved' | 'taken' | 'missing'>;
  delete(skill: BotSkillEntity): Promise<void>;
  /**
   * A skill installed from elsewhere, its origin and its files, in one
   * transaction under the same lock and cap as `insert`.
   */
  insertInstalled(
    skill: BotSkillEntity,
    origin: InstalledSkillOrigin,
    files: readonly SkillPackageFile[],
    max: number,
  ): Promise<'inserted' | 'full' | 'taken' | 'missing'>;
  /** The bot's installed skills' origins and file lists, by skill id; a skill not installed has none. */
  findInstalled(organizationId: string, botId: string): Promise<Map<string, InstalledSkillRecord>>;
  /** One skill's origin, null when it was not installed. */
  findOrigin(organizationId: string, skillId: string): Promise<InstalledSkillOrigin | null>;
  /** One file an installed skill brought, by its path. */
  findFile(organizationId: string, skillId: string, path: string): Promise<SkillPackageFile | null>;
}
