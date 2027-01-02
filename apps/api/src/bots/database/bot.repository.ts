import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { likeContains } from '@oppenheimer/backend-core';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { foreignKeyViolationOf, uniqueViolationOf } from '@oppenheimer/backend-ddd/persistence';
import type { BotId, HostId, OrganizationId, UserId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import type { EntityManager, Repository } from 'typeorm';
import { BotCopyRegistry } from '../application/bot-copy.registry';
import { BotResource } from '../bots.resource';
import type { BotEntity } from '../domain/bot.entity';
import type { Placement } from '../domain/bot.types';
import { comparableBotName } from '../domain/bot-list.policy';
import type { BotDocumentEntity } from '../domain/documents/bot-document.entity';
import { placeInOrder } from '../domain/sidebar/bot-order.policy';
import { BotMapper } from './bot.mapper';
import { BotOrmEntity } from './bot.orm-entity';
import type {
  BotDeleteBinding,
  BotInsertOptions,
  BotListFilter,
  BotListPage,
  BotRepositoryPort,
  BotWriteOutcome,
  SoleBotsByName,
} from './bot.repository.port';
import { BotDocumentMapper } from './bot-document.mapper';
import { BotDocumentOrmEntity } from './bot-document.orm-entity';
import { BotDocumentRevisionOrmEntity } from './bot-document-revision.orm-entity';
import { BotGroupOrmEntity } from './bot-group.orm-entity';
import { BotSkillMapper } from './bot-skill.mapper';
import { BotSkillOrmEntity } from './bot-skill.orm-entity';

/** `comparableBotName` in SQL, of the `bot` a query reads. */
const COMPARABLE_NAME_SQL = `REGEXP_REPLACE(REGEXP_REPLACE(LOWER(bot.name), '^[[:space:]]+|[[:space:]]+$', '', 'g'),
          '[[:space:]_-]+', ' ', 'g')`;

/** Matches no row: what an empty `ids` filter asks for. */
export const NO_ID = '00000000-0000-0000-0000-000000000000';

@Injectable()
export class BotRepository extends ScopedRepositoryBase<BotOrmEntity> implements BotRepositoryPort {
  protected readonly resource = BotResource;
  protected readonly alias = 'bot';

  constructor(
    @InjectRepository(BotOrmEntity)
    protected readonly repository: Repository<BotOrmEntity>,
    private readonly mapper: BotMapper,
    private readonly documents: BotDocumentMapper,
    private readonly skills: BotSkillMapper,
    private readonly copies: BotCopyRegistry,
    private readonly outbox: OutboxService,
  ) {
    super();
  }

  async findAll(scope: AccessScope): Promise<BotEntity[]> {
    const records = await this.employeesOrder(scope).getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findPage(
    scope: AccessScope,
    filter: BotListFilter,
    offset: number,
    limit: number,
  ): Promise<BotListPage> {
    const query = this.employeesOrder(scope);
    if (filter.q) query.andWhere('bot.name ILIKE :pattern', { pattern: likeContains(filter.q) });
    if (filter.ids) query.andWhere('bot.id IN (:...ids)', { ids: [...filter.ids, NO_ID] });
    if (filter.names) {
      // The empty name is no bot's, so an empty list keeps none.
      query.andWhere(`${COMPARABLE_NAME_SQL} IN (:...names)`, {
        names: [...filter.names.map(comparableBotName), ''],
      });
    }
    if (filter.createdByUserId) {
      query.andWhere('bot.createdByUserId = :createdBy', { createdBy: filter.createdByUserId });
    }
    // Plain OFFSET and LIMIT: the join adds no rows, so no TypeORM paging subquery is needed.
    const total = await query.clone().getCount();
    const records = await query.offset(offset).limit(limit).getMany();
    return { items: records.map((record) => this.mapper.toDomain(record)), total };
  }

  async findSoleByNames(
    scope: AccessScope,
    names: readonly string[],
    createdByUserId: UserId,
  ): Promise<SoleBotsByName> {
    const wanted = [...new Set(names.map(comparableBotName))];
    if (wanted.length === 0) return new Map();
    // A group is kept only when it is one bot, so each MIN is that bot's own.
    const rows = await this.scopedQuery(scope)
      .select(COMPARABLE_NAME_SQL, 'comparable')
      .addSelect('MIN(CAST(bot.id AS text))', 'id')
      .addSelect('MIN(bot.name)', 'name')
      .andWhere('bot.createdByUserId = :createdBy', { createdBy: createdByUserId })
      .andWhere(`${COMPARABLE_NAME_SQL} IN (:...names)`, { names: wanted })
      .groupBy(COMPARABLE_NAME_SQL)
      .having('COUNT(*) = 1')
      .getRawMany<{ comparable: string; id: BotId; name: string }>();
    return new Map(rows.map(({ comparable, id, name }) => [comparable, { id, name }]));
  }

  /**
   * The Employees order, which every list of bots draws: the groups by their
   * position, Ungrouped after them, each group's bots by position. The groups
   * break a tie as `BotGroupRepository.findAll` does (position, createdAt,
   * id), so this and the groups read the console sorts by never disagree, and
   * a group's bots stay together. IDX_bot_group_position, and
   * UQ_bot_group_organization_id for the join.
   */
  private employeesOrder(scope: AccessScope) {
    return this.scopedQuery(scope)
      .leftJoin(
        BotGroupOrmEntity,
        'botGroup',
        'botGroup.organizationId = bot.organizationId AND botGroup.id = bot.groupId',
      )
      .orderBy('botGroup.position', 'ASC', 'NULLS LAST')
      .addOrderBy('botGroup.createdAt', 'ASC', 'NULLS LAST')
      .addOrderBy('bot.groupId', 'ASC', 'NULLS LAST')
      .addOrderBy('bot.position', 'ASC')
      .addOrderBy('bot.createdAt', 'ASC')
      .addOrderBy('bot.id', 'ASC');
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<BotEntity>> {
    const record = await this.scopedQuery(scope).andWhere('bot.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async acknowledge(scope: AccessScope, id: string): Promise<boolean> {
    // Read through the scope first: the write names the row the caller may reach.
    const found = await this.scopedQuery(scope)
      .select(['bot.id', 'bot.organizationId'])
      .andWhere('bot.id = :id', { id })
      .getOne();
    if (!found) return false;
    await this.repository
      .createQueryBuilder()
      .update(BotOrmEntity)
      // The database's clock, the one every message's time is written with.
      .set({ acknowledgedAt: () => 'now()' })
      .where('id = :id AND "organizationId" = :organizationId', {
        id: found.id,
        organizationId: found.organizationId,
      })
      .execute();
    return true;
  }

  async findForTurn(organizationId: OrganizationId, botId: BotId): Promise<Option<BotEntity>> {
    // UQ_bot_organization_id.
    const record = await this.repository.findOne({ where: { organizationId, id: botId } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findForHomeHost(hostId: HostId, botId: BotId): Promise<Option<BotEntity>> {
    // The primary key; the host is a condition on that one row.
    const record = await this.repository.findOne({ where: { id: botId, homeHostId: hostId } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findOneByIdempotencyKey(scope: AccessScope, key: string): Promise<Option<BotEntity>> {
    // UQ_bot_organization_idempotency.
    const record = await this.scopedQuery(scope)
      .andWhere('bot.idempotencyKey = :key', { key })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async namesIn(scope: AccessScope): Promise<string[]> {
    const rows = await this.scopedQuery(scope).select('bot.name', 'name').getRawMany<{
      name: string;
    }>();
    return rows.map((row) => row.name);
  }

  async namesById(scope: AccessScope): Promise<ReadonlyMap<string, string>> {
    const rows = await this.scopedQuery(scope)
      .select('bot.id', 'id')
      .addSelect('bot.name', 'name')
      .getRawMany<{ id: string; name: string }>();
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  async insert(
    bot: BotEntity,
    documents: readonly BotDocumentEntity[],
    options: BotInsertOptions = {},
  ): Promise<BotWriteOutcome> {
    const { creator, skills = [], copyOf } = options;
    const outcome = await this.writing(async (manager) => {
      await manager.getRepository(BotOrmEntity).insert(this.mapper.toPersistence(bot));
      if (documents.length > 0) {
        await manager
          .getRepository(BotDocumentOrmEntity)
          .insert(documents.map((document) => this.documents.toPersistence(document)));
      }
      const revisions = documents.flatMap((document) => document.pendingRevision ?? []);
      if (revisions.length > 0) {
        await manager
          .getRepository(BotDocumentRevisionOrmEntity)
          .insert(revisions.map((revision) => this.documents.revisionToRecord(revision)));
      }
      if (skills.length > 0) {
        // At most BOT_SKILLS_MAX rows.
        await manager
          .getRepository(BotSkillOrmEntity)
          .insert(skills.map((skill) => this.skills.toPersistence(skill)));
      }
      if (copyOf) {
        await this.copies.copyWithin(manager, {
          organizationId: bot.organizationId,
          sourceId: copyOf,
          botId: bot.id,
        });
      }
      if (bot.placement !== null) {
        bot.placed(await placeBot(manager, bot.organizationId, bot.groupId, bot.id, bot.placement));
      }
      if (creator) {
        // The creator still holds the level the caller checked, and holds it
        // until this commits: `FOR SHARE` reads the level last committed and
        // makes an edit of its row wait for this transaction (UQ_bot_organization_id).
        // Taken last, after the group's rows, so it never waits holding a lock
        // a placement into the creator's own group needs first.
        const rows: { permission: string }[] = await manager.query(
          `SELECT permission FROM bot WHERE "organizationId" = $1 AND id = $2 FOR SHARE`,
          [bot.organizationId, creator.botId],
        );
        if (rows[0]?.permission !== creator.permission) {
          throw new CreatorChanged();
        }
      }
      if (copyOf) {
        // What was copied above was all of it only if the source was still there:
        // deleted first, its tool decisions and rules would be missing from the
        // copy. Taken last for the reason the creator's lock is.
        const rows: unknown[] = await manager.query(
          `SELECT 1 FROM bot WHERE "organizationId" = $1 AND id = $2 FOR KEY SHARE`,
          [bot.organizationId, copyOf],
        );
        if (rows.length === 0) throw new SourceGone();
      }
      await this.outbox.stageEvents(
        manager,
        documents.flatMap((document) => document.domainEvents),
      );
      for (const document of documents) document.written();
      return 'saved';
    });
    if (outcome === 'saved') for (const document of documents) document.clearEvents();
    return outcome;
  }

  async save(bot: BotEntity): Promise<BotWriteOutcome> {
    return this.writing(async (manager) => {
      // Only what this edit set: a concurrent edit's columns are left as it wrote them.
      const changes = Object.fromEntries(
        [...bot.editedFields].map((field) => [field, bot[field]]),
      ) as Partial<BotOrmEntity>;
      const result = await manager
        .createQueryBuilder()
        .update(BotOrmEntity)
        .set(changes)
        .where('id = :id AND "organizationId" = :organizationId', {
          id: bot.id,
          organizationId: bot.organizationId,
        })
        .execute();
      if (result.affected !== 1) return 'missing';
      if (bot.placement !== null) {
        bot.placed(await placeBot(manager, bot.organizationId, bot.groupId, bot.id, bot.placement));
      }
      return 'saved';
    });
  }

  async delete(bot: BotEntity): Promise<'deleted' | { boundTo: BotDeleteBinding }> {
    // Documents, revisions and memory cascade with the bot (their composite
    // keys); a Telegram bot it answers on, a WhatsApp number it is the
    // default of, or a WhatsApp chat it answers in, holds it (`NO ACTION`).
    try {
      await this.repository.delete({ id: bot.id, organizationId: bot.organizationId });
      return 'deleted';
    } catch (error) {
      const constraint = foreignKeyViolationOf(error);
      if (constraint === 'FK_telegram_account_answering_bot') return { boundTo: 'telegram' };
      if (
        constraint === 'FK_whatsapp_account_answering_bot' ||
        constraint === 'FK_whatsapp_chat_grant_bot'
      )
        return { boundTo: 'whatsapp' };
      throw error;
    }
  }

  /**
   * One transaction; a group deleted under the write answers `group-missing`,
   * a creation whose idempotency key another write already used `taken`, one
   * whose creator was deleted or changed level `creator-changed`, and a
   * duplicate whose source was deleted `missing` (the whole transaction rolled
   * back), not a 500.
   */
  private async writing(
    work: (manager: EntityManager) => Promise<BotWriteOutcome>,
  ): Promise<BotWriteOutcome> {
    try {
      // The outbox's transaction, so what an insert stages wakes the relay once it commits.
      return await this.outbox.transaction(work);
    } catch (error) {
      if (error instanceof SourceGone) return 'missing';
      if (error instanceof CreatorChanged) return 'creator-changed';
      if (uniqueViolationOf(error) === 'UQ_bot_organization_idempotency') return 'taken';
      const missing = foreignKeyViolationOf(error);
      if (missing === 'FK_bot_group') return 'group-missing';
      if (missing === 'FK_bot_created_by_bot') return 'creator-changed';
      throw error;
    }
  }
}

/** Rolls a creation back when its creator no longer holds the level it was checked at. */
class CreatorChanged extends Error {}

/** Rolls a duplicate back when the bot it copies was deleted under it. */
class SourceGone extends Error {}

/**
 * Put `botId` at `at` among its group's bots and renumber the group 0…n-1,
 * under a lock on the group's rows so two moves into one group take turns.
 * Answers the bot's position. Only rows whose position changes are written.
 */
export async function placeBot(
  manager: EntityManager,
  organizationId: OrganizationId,
  groupId: string | null,
  botId: BotId,
  at: Placement,
): Promise<number> {
  // IDX_bot_group_position; `IS NULL` is indexable where IS NOT DISTINCT FROM is not.
  const rows: { id: string }[] = await manager.query(
    `SELECT id FROM bot
      WHERE "organizationId" = $1 AND ${groupId === null ? '"groupId" IS NULL' : '"groupId" = $2'}
      ORDER BY "position", "createdAt", id
      FOR UPDATE`,
    groupId === null ? [organizationId] : [organizationId, groupId],
  );
  const order = placeInOrder(
    rows.map((row) => row.id),
    botId,
    at,
  );
  await renumber(manager, 'bot', order);
  return order.indexOf(botId);
}

/** Write positions 0…n-1 in `order`, touching only the rows whose position changes. */
export async function renumber(
  manager: EntityManager,
  table: 'bot' | 'bot_group',
  order: readonly string[],
): Promise<void> {
  if (order.length === 0) return;
  await manager.query(
    `UPDATE ${table} AS t SET "position" = o.ordinality - 1
       FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, ordinality)
      WHERE t.id = o.id AND t."position" <> o.ordinality - 1`,
    [order],
  );
}
