import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { None, type Option, Some } from 'oxide.ts';
import { DataSource, type EntityManager, IsNull, Repository } from 'typeorm';
import { BotSkillMapper } from '../bot-skill.mapper';
import { BotResource } from '../bots.resource';
import type { BotSkillEntity } from '../domain/bot-skill.entity';
import { violated } from './bot.repository';
import { BotSkillOrmEntity } from './bot-skill.orm-entity';
import type { BotSkillRepositoryPort, SkillExpectation } from './bot-skill.repository.port';

const UNIQUE_VIOLATION = '23505';
const NAME_CONSTRAINT = 'UQ_bot_skill_name';

/** A bot's skills, every read through `UQ_bot_skill_name`. */
@Injectable()
export class BotSkillRepository
  extends ScopedRepositoryBase<BotSkillOrmEntity>
  implements BotSkillRepositoryPort
{
  protected readonly resource = BotResource;
  protected readonly alias = 'skill';

  constructor(
    @InjectRepository(BotSkillOrmEntity)
    protected readonly repository: Repository<BotSkillOrmEntity>,
    private readonly dataSource: DataSource,
    private readonly mapper: BotSkillMapper,
  ) {
    super();
  }

  async findAll(scope: AccessScope, botId: string): Promise<BotSkillEntity[]> {
    const records = await this.scopedQuery(scope)
      .andWhere('skill.botId = :botId', { botId })
      .orderBy('skill.name', 'ASC')
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findAllForTurn(organizationId: string, botId: string): Promise<BotSkillEntity[]> {
    const records = await this.repository.find({
      where: { organizationId, botId, archivedAt: IsNull() },
      order: { name: 'ASC' },
    });
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findOneById(
    scope: AccessScope,
    botId: string,
    skillId: string,
  ): Promise<Option<BotSkillEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('skill.botId = :botId AND skill.id = :skillId', { botId, skillId })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findOneByName(
    scope: AccessScope,
    botId: string,
    name: string,
  ): Promise<Option<BotSkillEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('skill.botId = :botId AND skill.name = :name', { botId, name })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async insert(
    skill: BotSkillEntity,
    max: number,
  ): Promise<'inserted' | 'full' | 'taken' | 'missing'> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const locked: unknown[] = await manager.query(
          `SELECT id FROM bot WHERE "organizationId" = $1 AND id = $2 FOR NO KEY UPDATE`,
          [skill.organizationId, skill.botId],
        );
        if (locked.length === 0) return 'missing' as const;
        if (await this.full(manager, skill, max)) return 'full' as const;
        await manager.getRepository(BotSkillOrmEntity).insert(this.mapper.toPersistence(skill));
        return 'inserted' as const;
      });
    } catch (error) {
      if (violated(error, UNIQUE_VIOLATION, NAME_CONSTRAINT)) return 'taken';
      throw error;
    }
  }

  async save(
    skill: BotSkillEntity,
    expected?: SkillExpectation,
    restoring?: { max: number },
  ): Promise<'saved' | 'taken' | 'missing' | 'full'> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        if (restoring) {
          // A skill brought back counts toward the cap again: checked under the
          // bot's lock, as an add is, so two restores cannot both take the last place.
          const locked: unknown[] = await manager.query(
            `SELECT id FROM bot WHERE "organizationId" = $1 AND id = $2 FOR NO KEY UPDATE`,
            [skill.organizationId, skill.botId],
          );
          if (locked.length === 0) return 'missing' as const;
          if (await this.full(manager, skill, restoring.max)) return 'full' as const;
        }
        const query = manager
          .createQueryBuilder()
          .update(BotSkillOrmEntity)
          .set({
            name: skill.name,
            description: skill.description,
            body: skill.body,
            userInvocable: skill.userInvocable,
            modelInvocable: skill.modelInvocable,
            source: skill.source,
            pinned: skill.pinned,
            archivedAt: skill.archivedAt,
            mergedInto: skill.mergedInto,
            // A use the entity knows of (a restore, a merge) never moves the stored one back.
            ...(skill.lastUsedAt && {
              lastUsedAt: () => 'GREATEST("lastUsedAt", :lastUsedAt)',
            }),
          })
          .setParameter('lastUsedAt', skill.lastUsedAt)
          .where('id = :id AND "organizationId" = :organizationId AND "botId" = :botId', {
            id: skill.id,
            organizationId: skill.organizationId,
            botId: skill.botId,
          });
        if (expected) {
          query.andWhere('body = :expectedBody AND source = :expectedSource', {
            expectedBody: expected.body,
            expectedSource: expected.source,
          });
          if (expected.pinned !== undefined) {
            query.andWhere('pinned = :expectedPinned', { expectedPinned: expected.pinned });
          }
          if (expected.lastUsedAt !== undefined) {
            query.andWhere('"lastUsedAt" IS NOT DISTINCT FROM :expectedLastUsedAt', {
              expectedLastUsedAt: expected.lastUsedAt,
            });
          }
        }
        const result = await query.execute();
        return result.affected === 1 ? ('saved' as const) : ('missing' as const);
      });
    } catch (error) {
      if (violated(error, UNIQUE_VIOLATION, NAME_CONSTRAINT)) return 'taken';
      throw error;
    }
  }

  /** Whether the bot keeps `max` skills in use besides this one; archived ones do not count. */
  private async full(manager: EntityManager, skill: BotSkillEntity, max: number): Promise<boolean> {
    const [{ count }]: { count: number }[] = await manager.query(
      `SELECT count(*)::int AS count FROM bot_skill
        WHERE "organizationId" = $1 AND "botId" = $2 AND "archivedAt" IS NULL AND id <> $3`,
      [skill.organizationId, skill.botId, skill.id],
    );
    return count >= max;
  }

  async markUsed(
    organizationId: string,
    botId: string,
    name: string,
    at: Date,
    byCommand = false,
  ): Promise<void> {
    // UQ_bot_skill_name; neither column is in an index, so this is a HOT update,
    // and it leaves "updatedAt" alone: a use is not an edit.
    await this.repository.query(
      `UPDATE bot_skill
          SET "lastUsedAt" = GREATEST("lastUsedAt", $4),
              "commandRunAt" = CASE WHEN $5 THEN GREATEST("commandRunAt", $4) ELSE "commandRunAt" END
        WHERE "organizationId" = $1 AND "botId" = $2 AND name = $3`,
      [organizationId, botId, name, at, byCommand],
    );
  }

  async delete(skill: BotSkillEntity): Promise<void> {
    await this.repository.delete({
      id: skill.id,
      organizationId: skill.organizationId,
      botId: skill.botId,
    });
  }
}
