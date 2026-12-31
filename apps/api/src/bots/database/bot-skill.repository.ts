import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { uniqueViolationOf } from '@oppenheimer/backend-ddd/persistence';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { DataSource, IsNull, Repository } from 'typeorm';
import { BotResource } from '../bots.resource';
import type { BotSkillEntity } from '../domain/skills/bot-skill.entity';
import { BotSkillMapper } from './bot-skill.mapper';
import { BotSkillOrmEntity } from './bot-skill.orm-entity';
import type {
  BotSkillExpected,
  BotSkillInsertOutcome,
  BotSkillRepositoryPort,
  BotSkillSaveOutcome,
} from './bot-skill.repository.port';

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

  async findAll(scope: AccessScope, botId: BotId): Promise<BotSkillEntity[]> {
    const records = await this.scopedQuery(scope)
      .andWhere('skill.botId = :botId', { botId })
      .orderBy('skill.name', 'ASC')
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findAllForTurn(organizationId: OrganizationId, botId: BotId): Promise<BotSkillEntity[]> {
    const records = await this.repository.find({
      where: { organizationId, botId, archivedAt: IsNull() },
      order: { name: 'ASC' },
    });
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findOneById(
    scope: AccessScope,
    botId: BotId,
    skillId: string,
  ): Promise<Option<BotSkillEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('skill.botId = :botId AND skill.id = :skillId', { botId, skillId })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findOneByName(
    scope: AccessScope,
    botId: BotId,
    name: string,
  ): Promise<Option<BotSkillEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('skill.botId = :botId AND skill.name = :name', { botId, name })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async insert(skill: BotSkillEntity, max: number): Promise<BotSkillInsertOutcome> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const locked: unknown[] = await manager.query(
          `SELECT id FROM bot WHERE "organizationId" = $1 AND id = $2 FOR NO KEY UPDATE`,
          [skill.organizationId, skill.botId],
        );
        if (locked.length === 0) return 'missing' as const;
        const [{ count }]: { count: number }[] = await manager.query(
          `SELECT count(*)::int AS count FROM bot_skill
            WHERE "organizationId" = $1 AND "botId" = $2`,
          [skill.organizationId, skill.botId],
        );
        if (count >= max) return 'full' as const;
        await manager.getRepository(BotSkillOrmEntity).insert(this.mapper.toPersistence(skill));
        return 'inserted' as const;
      });
    } catch (error) {
      if (uniqueViolationOf(error) === NAME_CONSTRAINT) return 'taken';
      throw error;
    }
  }

  async save(skill: BotSkillEntity, expected?: BotSkillExpected): Promise<BotSkillSaveOutcome> {
    try {
      // Only what this edit changed: a concurrent edit's columns are left as it wrote them.
      const changes = Object.fromEntries(
        [...skill.editedFields].map((field) => [field, skill[field]]),
      ) as Partial<BotSkillOrmEntity>;
      const query = this.repository
        .createQueryBuilder()
        .update(BotSkillOrmEntity)
        .set({
          ...changes,
          // The bot is named only over the words it read: words a person wrote
          // since stay theirs, or the curator would rewrite them.
          ...(changes.source === 'bot' && {
            source: () =>
              'CASE WHEN name = :readName AND description = :readDescription AND body = :readBody THEN :bot ELSE source END',
          }),
          // Counted on the row, so two edits at once are two revisions.
          ...(skill.reworded && { revision: () => 'revision + 1' }),
          // A use the entity knows of (a restore, a merge) never moves the stored one back.
          ...(skill.lastUsedAt && {
            lastUsedAt: () => 'GREATEST("lastUsedAt", :lastUsedAt)',
          }),
        })
        .setParameters({
          lastUsedAt: skill.lastUsedAt,
          readName: skill.wordsRead?.name,
          readDescription: skill.wordsRead?.description,
          readBody: skill.wordsRead?.body,
          bot: 'bot',
        })
        .where('id = :id AND "organizationId" = :organizationId AND "botId" = :botId', {
          id: skill.id,
          organizationId: skill.organizationId,
          botId: skill.botId,
        });
      if (expected) {
        if (expected.body !== undefined) {
          query.andWhere('body = :expectedBody', { expectedBody: expected.body });
        }
        if (expected.source !== undefined) {
          query.andWhere('source = :expectedSource', { expectedSource: expected.source });
        }
        if (expected.revision !== undefined) {
          query.andWhere('revision = :expectedRevision', { expectedRevision: expected.revision });
        }
        if (expected.pinned !== undefined) {
          query.andWhere('pinned = :expectedPinned', { expectedPinned: expected.pinned });
        }
        if (expected.unusedSince) {
          query.andWhere('("lastUsedAt" IS NULL OR "lastUsedAt" < :unusedSince)', {
            unusedSince: expected.unusedSince,
          });
        }
      }
      const result = await query.execute();
      if (result.affected === 1) return 'saved';
      return expected ? 'changed' : 'missing';
    } catch (error) {
      if (uniqueViolationOf(error) === NAME_CONSTRAINT) return 'taken';
      throw error;
    }
  }

  async markUsed(
    organizationId: OrganizationId,
    botId: BotId,
    name: string,
    at: Date,
  ): Promise<void> {
    // UQ_bot_skill_name; "lastUsedAt" is in no index, so this is a HOT update,
    // and it leaves "updatedAt" alone: a use is not an edit.
    await this.repository.query(
      `UPDATE bot_skill SET "lastUsedAt" = $4
        WHERE "organizationId" = $1 AND "botId" = $2 AND name = $3
          AND ("lastUsedAt" IS NULL OR "lastUsedAt" < $4)`,
      [organizationId, botId, name, at],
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
