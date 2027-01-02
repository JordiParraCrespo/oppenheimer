import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import {
  type KeysetCursor,
  type KeysetOrder,
  type KeysetPage,
  keysetAfter,
  keysetPage,
} from '@oppenheimer/backend-ddd';
import { uniqueViolationOf } from '@oppenheimer/backend-ddd/persistence';
import { type BotId, type BotMemoryOrder, type OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { DataSource, type EntityManager, Repository, type SelectQueryBuilder } from 'typeorm';
import { type ListPage, type ListPageRequest, readListPage } from '../../config/list-page';
import { BotMemoryClearRegistry } from '../application/bot-memory-clear.registry';
import { BotResource } from '../bots.resource';
import type { BotMemoryFactEntity } from '../domain/memory/bot-memory-fact.entity';
import { placedLinesOf } from '../domain/memory/memory-place.policy';
import type { MemoryWrites } from '../domain/memory/memory-save.policy';
import { BotMemoryFactMapper } from './bot-memory-fact.mapper';
import { BotMemoryFactOrmEntity, positionByDate } from './bot-memory-fact.orm-entity';
import type {
  BotCappedInsertOutcome,
  BotMemoryFactRepositoryPort,
} from './bot-memory-fact.repository.port';

/**
 * A bot's facts, and the `person` facts its owner's other bots keep: what
 * one bot learned about its owner, every bot of theirs reads
 * (`IDX_bot_memory_fact_bot`, `IDX_bot_memory_fact_person` by the sibling
 * bots' ids, those through `IDX_bot_created_by`). A bot with no owner has no
 * siblings.
 */
const OWNER_OF_BOT = `SELECT owner."createdByUserId" FROM bot owner WHERE owner.id = :botId`;
/** Every bot that person made in the fact's workspace, the bot itself among them. */
const OWNERS_BOTS = `SELECT sibling.id FROM bot sibling
   WHERE sibling."organizationId" = fact."organizationId"
     AND sibling."createdByUserId" = (${OWNER_OF_BOT})`;
/** The bot's own facts, and the facts about its owner that any bot of theirs keeps. */
const KEPT_BY_OR_SHARED_WITH = `(fact."botId" = :botId OR (fact."scope" = 'person' AND fact."botId" IN (${OWNERS_BOTS})))`;

/** Every bot the caller made in the fact's workspace. */
const CALLERS_BOTS = `SELECT mine.id FROM bot mine
   WHERE mine."organizationId" = fact."organizationId" AND mine."createdByUserId" = :userId`;

/** A fact about the caller is theirs when one of their bots keeps it in the `person` scope. */
const ABOUT_CALLER = `fact."scope" = 'person' AND fact."botId" IN (${CALLERS_BOTS})`;

/** The room over a top line that is dated now or later, for one to go on top of it. */
const ABOVE_TOP_SECONDS = 0.000001;

const ID_CONSTRAINT = 'PK_bot_memory_fact';

/** Facts newest first, whichever bots keep them. */
const FACT_ORDER: KeysetOrder = {
  key: '"fact"."createdAt"',
  keyType: 'timestamptz',
  id: '"fact"."id"',
  idType: 'uuid',
  direction: 'DESC',
};

/** What each way to read a bot's memory goes by; `position` is `numeric`, so it is compared as one. */
const MEMORY_ORDERS: Record<BotMemoryOrder, KeysetOrder> = {
  newest: FACT_ORDER,
  placed: { ...FACT_ORDER, key: '"fact"."position"', keyType: 'numeric' },
};

@Injectable()
export class BotMemoryFactRepository
  extends ScopedRepositoryBase<BotMemoryFactOrmEntity>
  implements BotMemoryFactRepositoryPort
{
  protected readonly resource = BotResource;
  protected readonly alias = 'fact';

  constructor(
    @InjectRepository(BotMemoryFactOrmEntity)
    protected readonly repository: Repository<BotMemoryFactOrmEntity>,
    private readonly dataSource: DataSource,
    private readonly mapper: BotMemoryFactMapper,
    private readonly clears: BotMemoryClearRegistry,
  ) {
    super();
  }

  async findAll(scope: AccessScope, botId: BotId): Promise<BotMemoryFactEntity[]> {
    return this.newestFirst(this.scopedQuery(scope).andWhere(KEPT_BY_OR_SHARED_WITH, { botId }));
  }

  findPageForBot(
    scope: AccessScope,
    botId: BotId,
    order: BotMemoryOrder,
    page: ListPageRequest,
  ): Promise<ListPage<BotMemoryFactEntity>> {
    const query = this.scopedQuery(scope).andWhere(KEPT_BY_OR_SHARED_WITH, { botId });
    return readListPage(query, MEMORY_ORDERS[order], page, (record) =>
      this.mapper.toDomain(record),
    );
  }

  async findAboutPerson(
    scope: AccessScope,
    limit: number,
    after?: KeysetCursor,
  ): Promise<KeysetPage<BotMemoryFactEntity>> {
    // IDX_bot_memory_fact_person, by the ids of the caller's bots (IDX_bot_created_by),
    // each bot's range read backwards from the cursor.
    const query = this.scopedQuery(scope)
      .andWhere(ABOUT_CALLER, { userId: scope.userId })
      .addSelect(`(${FACT_ORDER.key})::text`, 'sortKey')
      .orderBy(FACT_ORDER.key, 'DESC')
      .addOrderBy(FACT_ORDER.id, 'DESC')
      // One more than asked for, so "is there another page" needs no count.
      .limit(limit + 1);
    if (after) {
      const predicate = keysetAfter(FACT_ORDER, after);
      query.andWhere(predicate.sql, predicate.params);
    }
    const { entities, raw } = await query.getRawAndEntities<{ sortKey: string }>();
    const page = keysetPage(
      entities.map((record, index) => ({ record, sortKey: String(raw[index]?.sortKey) })),
      limit,
      (row) => ({ key: row.sortKey, id: row.record.id }),
    );
    return { items: page.items.map((row) => this.mapper.toDomain(row.record)), next: page.next };
  }

  countAboutPerson(scope: AccessScope): Promise<number> {
    return this.scopedQuery(scope).andWhere(ABOUT_CALLER, { userId: scope.userId }).getCount();
  }

  async findAllForTurn(
    organizationId: OrganizationId,
    botId: BotId,
  ): Promise<BotMemoryFactEntity[]> {
    return this.newestFirst(
      this.repository
        .createQueryBuilder('fact')
        .where('fact.organizationId = :organizationId', { organizationId })
        .andWhere(KEPT_BY_OR_SHARED_WITH, { botId }),
    );
  }

  private async newestFirst(
    query: SelectQueryBuilder<BotMemoryFactOrmEntity>,
  ): Promise<BotMemoryFactEntity[]> {
    // IDX_bot_memory_fact_bot, scanned backwards.
    const records = await query
      .orderBy('fact.createdAt', 'DESC')
      .addOrderBy('fact.id', 'DESC')
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findOneById(
    scope: AccessScope,
    botId: BotId,
    factId: string,
  ): Promise<Option<BotMemoryFactEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('fact.botId = :botId AND fact.id = :factId', { botId, factId })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async insert(
    fact: BotMemoryFactEntity,
    max: number,
    makeRoom = false,
  ): Promise<BotCappedInsertOutcome> {
    return this.dataSource.transaction(async (manager) => {
      const bot = { organizationId: fact.organizationId, id: fact.botId };
      if (!(await this.lockBot(manager, bot))) return 'missing' as const;
      const count = await this.countOwn(manager, bot);
      if (count >= max) {
        if (!makeRoom) return 'full' as const;
        // The oldest log fact, through IDX_bot_memory_fact_bot.
        const [, dropped]: [unknown[], number] = await manager.query(
          `DELETE FROM bot_memory_fact WHERE id = (
             SELECT id FROM bot_memory_fact
              WHERE "organizationId" = $1 AND "botId" = $2 AND tier = 'log'
              ORDER BY "createdAt", id LIMIT 1)`,
          [fact.organizationId, fact.botId],
        );
        if (dropped === 0) return 'full' as const;
      }
      await manager.getRepository(BotMemoryFactOrmEntity).insert(this.mapper.toPersistence(fact));
      return 'inserted' as const;
    });
  }

  async save(fact: BotMemoryFactEntity): Promise<'saved' | 'missing'> {
    // Only what this edit changed: a concurrent edit's columns are left as it wrote them.
    const changes = Object.fromEntries(
      [...fact.editedFields].map((field) => [field, fact[field]]),
    ) as Partial<BotMemoryFactOrmEntity>;
    const result = await this.repository
      .createQueryBuilder()
      .update(BotMemoryFactOrmEntity)
      .set(changes)
      .where('id = :id AND "organizationId" = :organizationId AND "botId" = :botId', {
        id: fact.id,
        organizationId: fact.organizationId,
        botId: fact.botId,
      })
      .execute();
    return result.affected === 1 ? 'saved' : 'missing';
  }

  async saveTogether(
    bot: { organizationId: OrganizationId; id: string },
    ids: readonly string[],
    max: number,
    decide: (kept: BotMemoryFactEntity[]) => MemoryWrites | { conflicts: string[] },
  ): Promise<'saved' | 'full' | 'missing' | { conflicts: string[] }> {
    let added: string[] = [];
    const save = this.dataSource.transaction(async (manager) => {
      if (!(await this.lockBot(manager, bot))) return 'missing' as const;
      // Locked too: an edit or a forget of one fact does not take the bot's lock.
      const kept = await manager
        .getRepository(BotMemoryFactOrmEntity)
        .createQueryBuilder('fact')
        .where('fact.organizationId = :organizationId AND fact.botId = :botId', {
          organizationId: bot.organizationId,
          botId: bot.id,
        })
        .andWhere('fact.id = ANY(:ids)', { ids })
        .orderBy('fact.id')
        .setLock('pessimistic_write')
        .getMany();
      const writes = decide(kept.map((record) => this.mapper.toDomain(record)));
      if ('conflicts' in writes) return writes;
      added = writes.added.map((fact) => fact.id);
      if (writes.added.length > 0) {
        const count = await this.countOwn(manager, bot);
        if (count - writes.removed.length + writes.added.length > max) return 'full' as const;
      }
      await this.write(manager, bot, writes);
      return 'saved' as const;
    });
    try {
      return await save;
    } catch (error) {
      // An id a client made that another bot's fact has: which bot is not said.
      if (uniqueViolationOf(error) === ID_CONSTRAINT) return { conflicts: added };
      throw error;
    }
  }

  /** A statement for each kind of write, however many facts it holds. */
  private async write(
    manager: EntityManager,
    bot: { organizationId: OrganizationId; id: string },
    { added, edited, removed, places }: MemoryWrites,
  ): Promise<void> {
    const columnsOf = (facts: readonly BotMemoryFactEntity[]) => {
      const records = facts.map((fact) => this.mapper.toPersistence(fact));
      return [
        records.map((record) => record.id),
        records.map((record) => record.content),
        records.map((record) => record.source),
        records.map((record) => record.tier),
        records.map((record) => record.scope),
      ];
    };
    if (removed.length > 0) {
      await manager.query(
        `DELETE FROM bot_memory_fact
          WHERE "organizationId" = $1 AND "botId" = $2 AND id = ANY($3::uuid[])`,
        [bot.organizationId, bot.id, removed],
      );
    }
    if (edited.length > 0) {
      await manager.query(
        `UPDATE bot_memory_fact fact
            SET content = line.content, source = line.source, tier = line.tier,
                scope = line.scope, "updatedAt" = now()
           FROM unnest($3::uuid[], $4::varchar[], $5::varchar[], $6::varchar[], $7::varchar[])
             AS line(id, content, source, tier, scope)
          WHERE fact."organizationId" = $1 AND fact."botId" = $2 AND fact.id = line.id`,
        [bot.organizationId, bot.id, ...columnsOf(edited)],
      );
    }
    if (added.length > 0) {
      // A microsecond apart, the first of them newest: read newest first, they
      // keep the order they were written in.
      await manager.query(
        `INSERT INTO bot_memory_fact (id, "organizationId", "botId", content, source, tier, scope, "createdAt", "updatedAt", position)
         SELECT line.id, $1, $2, line.content, line.source, line.tier, line.scope, made.at, made.at, ${positionByDate('made.at')}
           FROM unnest($3::uuid[], $4::varchar[], $5::varchar[], $6::varchar[], $7::varchar[]) WITH ORDINALITY
                AS line(id, content, source, tier, scope, nth),
                LATERAL (SELECT now() - line.nth * interval '1 microsecond' AS at) made`,
        [bot.organizationId, bot.id, ...columnsOf(added)],
      );
    }
    if (places.length > 0) await this.place(manager, bot, places);
  }

  /**
   * The lines put where the person left them, each at a number between those
   * of the two it stands between, as they were read: one of the two may be
   * forgotten meanwhile, which takes no lock of the bot. On top is under this
   * second, so what the bot learns next still comes first.
   */
  private async place(
    manager: EntityManager,
    bot: { organizationId: OrganizationId; id: string },
    places: MemoryWrites['places'],
  ): Promise<void> {
    const lines = await manager
      .getRepository(BotMemoryFactOrmEntity)
      .createQueryBuilder('fact')
      .select(['fact.id', 'fact.position'])
      .where('fact.organizationId = :organizationId', { organizationId: bot.organizationId })
      .andWhere(KEPT_BY_OR_SHARED_WITH, { botId: bot.id })
      .orderBy('fact.position', 'DESC')
      .addOrderBy('fact.id', 'DESC')
      .getMany();
    const placed = placedLinesOf(lines, places);
    const positions = new Map(lines.map((line) => [line.id, line.position]));
    const positionOf = (id: string | null) => (id && positions.get(id)) || null;
    await manager.query(
      `UPDATE bot_memory_fact fact
          SET position = edge.low + (edge.high - edge.low) * (line.count + 1 - line.nth) / (line.count + 1)
         FROM unnest($3::uuid[], $4::numeric[], $5::numeric[], $6::int[], $7::int[])
                AS line(id, above, below, nth, count),
              LATERAL (
                SELECT coalesce(line.above, greatest(${positionByDate('now()')}, line.below + ${ABOVE_TOP_SECONDS})) AS high
              ) AS upper,
              LATERAL (SELECT upper.high, coalesce(line.below, upper.high - 1) AS low) AS edge
        WHERE fact."organizationId" = $1 AND fact."botId" = $2 AND fact.id = line.id`,
      [
        bot.organizationId,
        bot.id,
        placed.map((line) => line.id),
        placed.map((line) => positionOf(line.above)),
        placed.map((line) => positionOf(line.below)),
        placed.map((line) => line.nth),
        placed.map((line) => line.count),
      ],
    );
  }

  /** Whether the bot is there, its row locked: what an insert, a save of the document, a clear, a dream and its undo take in turn. */
  private async lockBot(
    manager: EntityManager,
    bot: { organizationId: OrganizationId; id: string },
  ): Promise<boolean> {
    const locked: unknown[] = await manager.query(
      `SELECT id FROM bot WHERE "organizationId" = $1 AND id = $2 FOR NO KEY UPDATE`,
      [bot.organizationId, bot.id],
    );
    return locked.length > 0;
  }

  private async countOwn(
    manager: EntityManager,
    bot: { organizationId: OrganizationId; id: string },
  ): Promise<number> {
    const [{ count }]: { count: number }[] = await manager.query(
      `SELECT count(*)::int AS count FROM bot_memory_fact
        WHERE "organizationId" = $1 AND "botId" = $2`,
      [bot.organizationId, bot.id],
    );
    return count;
  }

  async delete(fact: BotMemoryFactEntity): Promise<void> {
    await this.repository.delete({
      id: fact.id,
      organizationId: fact.organizationId,
      botId: fact.botId,
    });
  }

  async clear(bot: { organizationId: OrganizationId; id: BotId }): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      // The lock a dream and its undo take, so neither writes between these deletes.
      await this.lockBot(manager, bot);
      // At most BOT_MEMORY_FACTS_MAX rows, through IDX_bot_memory_fact_bot.
      await manager.delete(BotMemoryFactOrmEntity, {
        organizationId: bot.organizationId,
        botId: bot.id,
      });
      await this.clears.clearWithin(manager, { organizationId: bot.organizationId, botId: bot.id });
    });
  }
}
