import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Clock, Duration } from '@oppenheimer/backend-core';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { type BotId, type OrganizationId, QUEUE_NAMES } from '@oppenheimer/shared';
import { DataSource, type EntityManager } from 'typeorm';
import {
  BOT_CHAT_STATE_REPOSITORY,
  BOT_MEMORY_REWRITE_REPOSITORY,
} from '../../bots/bots.di-tokens';
import type { BotChatStateRepositoryPort } from '../../bots/database/bot-chat-state.repository.port';
import type { BotMemoryRewriteRepositoryPort } from '../../bots/database/bot-memory-rewrite.repository.port';
import type { DreamState, StoredDream } from '../domain/memory/bot-dream.policy';
import { BotMemoryDreamMapper } from './bot-memory-dream.mapper';
import type { BotMemoryDreamOrmEntity } from './bot-memory-dream.orm-entity';
import type {
  BotMemoryDreamRepositoryPort,
  DreamApplyOutcome,
  DreamWeight,
  DreamWrite,
} from './bot-memory-dream.repository.port';

/** The job that dreams a bot's memory; its payload is `{ organizationId, botId, force }`. */
export const DREAM_BOT_MEMORY_JOB = 'dream-bot-memory';
/** The skill curator's job, on the same queue: the dream's second half. */
export const CURATE_BOT_SKILLS_JOB = 'curate-bot-skills';

/** How long a Tidy now reads as under way without its job settling it: a lost job does not hold the row. */
const PENDING_FOR = '10 minutes';

const DREAM_COLUMNS = `id, "organizationId", "botId", "factsBefore", "factsAfter", note, "createdAt", "undoneAt"`;

type DreamRow = Pick<
  BotMemoryDreamOrmEntity,
  | 'id'
  | 'organizationId'
  | 'botId'
  | 'factsBefore'
  | 'factsAfter'
  | 'note'
  | 'createdAt'
  | 'undoneAt'
> & { outputFactIds?: string[]; snapshot?: string | null };

/**
 * A bot's latest dream and the rewrite it stands for. Every write locks the
 * bot's row first (`FOR NO KEY UPDATE`), the lock a fact's insert takes to
 * count against the cap, so a dream, its undo and a `remember` never
 * interleave. The facts a dream rewrites are the bot's own that it wrote itself
 * (`IDX_bot_memory_fact_bot`), at most `BOT_MEMORY_FACTS_MAX`; the dream's row
 * is read and written by its primary key.
 */
@Injectable()
export class BotMemoryDreamRepository implements BotMemoryDreamRepositoryPort {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly mapper: BotMemoryDreamMapper,
    @Inject(BOT_MEMORY_REWRITE_REPOSITORY)
    private readonly facts: BotMemoryRewriteRepositoryPort,
    @Inject(BOT_CHAT_STATE_REPOSITORY) private readonly chatState: BotChatStateRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async findState(organizationId: OrganizationId, botId: BotId): Promise<DreamState> {
    const [row]: (DreamRow & { pending: boolean })[] = await this.dataSource.query(
      `SELECT ${DREAM_COLUMNS},
              coalesce("requestedAt" > now() - interval '${PENDING_FOR}', false) AS pending
         FROM bot_memory_dream WHERE "organizationId" = $1 AND "botId" = $2`,
      [organizationId, botId],
    );
    return { latest: row ? this.mapper.toDomain(row) : null, pending: row?.pending ?? false };
  }

  async weigh(organizationId: OrganizationId, botId: BotId): Promise<DreamWeight> {
    const [row]: { rewritable: number; writesSince: number; lastDreamAt: Date | null }[] =
      await this.dataSource.query(
        `SELECT count(f.id) FILTER (WHERE f.source = 'bot')::int AS rewritable,
                count(f.id) FILTER (
                  WHERE greatest(f."createdAt", f."updatedAt") > coalesce(d."createdAt", '-infinity')
                )::int AS "writesSince",
                d."triedAt" AS "lastDreamAt"
           FROM (SELECT $1::uuid AS "organizationId", $2::uuid AS "botId") b
           LEFT JOIN bot_memory_dream d
             ON d."organizationId" = b."organizationId" AND d."botId" = b."botId"
           LEFT JOIN bot_memory_fact f
             ON f."organizationId" = b."organizationId" AND f."botId" = b."botId"
          GROUP BY d."createdAt", d."triedAt"`,
        [organizationId, botId],
      );
    return {
      rewritable: row?.rewritable ?? 0,
      writesSince: row?.writesSince ?? 0,
      lastDreamAt: row?.lastDreamAt ? new Date(row.lastDreamAt) : null,
    };
  }

  async apply(dream: DreamWrite, max: number): Promise<DreamApplyOutcome> {
    return this.outbox.transaction(async (manager) => {
      if (!(await this.lockBot(manager, dream.organizationId, dream.botId))) {
        return 'missing' as const;
      }
      const current = await this.lockFacts(manager, dream.organizationId, dream.botId);
      const own = current.filter((fact) => fact.source === 'bot');
      if (!sameFacts(own, dream.read)) return 'changed' as const;
      if (current.length - own.length + dream.facts.length > max) return 'changed' as const;
      const readIds = dream.read.map((fact) => fact.id);
      const outputs = dream.facts.map((fact) => ({ ...fact, id: fact.keeps ?? randomUUID() }));
      const outputIds = outputs.filter((fact) => !fact.keeps).map((fact) => fact.id);
      // The record reads the facts it replaces as they stand, so it goes before the swap.
      await this.recordDream(manager, dream, readIds, outputIds);
      await this.facts.swapWithin(manager, dream, readIds, outputs);
      return 'applied' as const;
    });
  }

  async undo(
    organizationId: OrganizationId,
    botId: BotId,
    max: number,
  ): Promise<StoredDream | null> {
    return this.outbox.transaction(async (manager) => {
      if (!(await this.lockBot(manager, organizationId, botId))) return null;
      const [row]: DreamRow[] = await manager.query(
        `SELECT ${DREAM_COLUMNS}, "outputFactIds", snapshot::text AS snapshot FROM bot_memory_dream
          WHERE "organizationId" = $1 AND "botId" = $2 AND id IS NOT NULL AND "undoneAt" IS NULL`,
        [organizationId, botId],
      );
      if (!row) return null;
      const bot = { organizationId, botId };
      await this.facts.takeBackWithin(manager, bot, row.outputFactIds ?? []);
      await this.facts.restoreWithin(manager, bot, row.snapshot ?? '[]');
      await this.facts.trimWithin(manager, bot, max);
      const [[undone]]: [DreamRow[], number] = await manager.query(
        `UPDATE bot_memory_dream SET "undoneAt" = now(), "updatedAt" = now()
          WHERE "organizationId" = $1 AND "botId" = $2
          RETURNING ${DREAM_COLUMNS}`,
        [organizationId, botId],
      );
      return undone ? this.mapper.toDomain(undone) : null;
    });
  }

  async stageDream(
    organizationId: OrganizationId,
    botId: BotId,
    intervalMs: number,
    correlationId: string | null,
  ): Promise<boolean> {
    return this.outbox.transaction(async (manager) => {
      // The day's slot, claimed in the row's own write: of two turns ending
      // at once, one stages the dream and the other finds the slot taken.
      const claimed: unknown[] = await manager.query(
        `INSERT INTO bot_memory_dream ("organizationId", "botId", "triedAt")
         SELECT "organizationId", id, now() FROM bot WHERE "organizationId" = $1 AND id = $2
         ON CONFLICT ("organizationId", "botId") DO UPDATE SET "triedAt" = now(), "updatedAt" = now()
          WHERE bot_memory_dream."triedAt" <= now() - make_interval(secs => $3::double precision / 1000)
         RETURNING 1`,
        [organizationId, botId, intervalMs],
      );
      if (claimed.length === 0) return false;
      await this.stageJob(manager, organizationId, botId, false, correlationId);
      return true;
    });
  }

  isCurationDue(
    organizationId: OrganizationId,
    botId: BotId,
    intervalMs: number,
  ): Promise<boolean> {
    return this.chatState.isCurationDue(
      this.dataSource.manager,
      { organizationId, botId },
      intervalMs,
    );
  }

  async stageCuration(
    organizationId: OrganizationId,
    botId: BotId,
    timing: { intervalMs: number; delayMs: number },
    correlationId: string | null,
  ): Promise<boolean> {
    return this.outbox.transaction(async (manager) => {
      // The curator's day, claimed in one conditional write on the bot: of
      // two turns ending at once, one stages it.
      const bot = { organizationId, botId };
      if (!(await this.chatState.claimCurationWithin(manager, bot, timing.intervalMs))) {
        return false;
      }
      await this.outbox.stageJob(manager, {
        queue: QUEUE_NAMES.BOT_DREAMS,
        jobName: CURATE_BOT_SKILLS_JOB,
        payload: { organizationId, botId },
        reason: `bot ${botId}: a day since its skills were last tidied`,
        aggregateId: botId,
        correlationId,
        availableAt: this.clock.now().add(Duration.milliseconds(timing.delayMs)).toDate(),
      });
      return true;
    });
  }

  async requestDream(
    organizationId: OrganizationId,
    botId: BotId,
    correlationId: string | null,
  ): Promise<void> {
    await this.outbox.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO bot_memory_dream ("organizationId", "botId", "triedAt", "requestedAt")
         SELECT "organizationId", id, now(), now() FROM bot WHERE "organizationId" = $1 AND id = $2
         ON CONFLICT ("organizationId", "botId")
         DO UPDATE SET "triedAt" = now(), "requestedAt" = now(), "updatedAt" = now()`,
        [organizationId, botId],
      );
      await this.stageJob(manager, organizationId, botId, true, correlationId);
    });
  }

  async settle(organizationId: OrganizationId, botId: BotId): Promise<void> {
    await this.dataSource.query(
      `UPDATE bot_memory_dream SET "requestedAt" = NULL, "updatedAt" = now()
        WHERE "organizationId" = $1 AND "botId" = $2 AND "requestedAt" IS NOT NULL`,
      [organizationId, botId],
    );
  }

  private stageJob(
    manager: EntityManager,
    organizationId: OrganizationId,
    botId: BotId,
    force: boolean,
    correlationId: string | null,
  ): Promise<void> {
    return this.outbox.stageJob(manager, {
      queue: QUEUE_NAMES.BOT_DREAMS,
      jobName: DREAM_BOT_MEMORY_JOB,
      payload: { organizationId, botId, force },
      reason: force
        ? `bot ${botId}: its owner asked it to tidy its memory`
        : `bot ${botId}: it wrote enough to its memory since its last dream`,
      aggregateId: botId,
      correlationId,
    });
  }

  /**
   * Every fact of the bot, locked: an edit or a forget (which do not take the
   * bot's lock) either committed before and is seen here, or waits until the
   * dream's write is done and then finds its fact gone,
   * or left as it was and writes it.
   */
  private lockFacts(
    manager: EntityManager,
    organizationId: OrganizationId,
    botId: BotId,
  ): Promise<{ id: string; updatedAt: Date; source: string }[]> {
    return manager.query(
      `SELECT id, "updatedAt", source FROM bot_memory_fact
        WHERE "organizationId" = $1 AND "botId" = $2
        FOR UPDATE`,
      [organizationId, botId],
    );
  }

  /** The dream as the bot's row, with the facts it replaces as they stand (read before the swap). */
  private async recordDream(
    manager: EntityManager,
    dream: DreamWrite,
    readIds: readonly string[],
    outputIds: readonly string[],
  ): Promise<void> {
    await manager.query(
      `WITH replaced AS (
         SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f."createdAt", f.id), '[]'::jsonb) AS rows
           FROM bot_memory_fact f
          WHERE f."organizationId" = $1 AND f."botId" = $2 AND f.id = ANY($7::uuid[])
       )
       INSERT INTO bot_memory_dream
         ("organizationId", "botId", "triedAt", id, "factsBefore", "factsAfter", note,
          snapshot, "outputFactIds", "createdAt", "undoneAt", "updatedAt")
       SELECT $1, $2, now(), $3, $4, $5, $6, replaced.rows, $8::uuid[], now(), NULL, now()
         FROM replaced
       ON CONFLICT ("organizationId", "botId") DO UPDATE SET
         "triedAt" = now(), id = EXCLUDED.id, "factsBefore" = EXCLUDED."factsBefore",
         "factsAfter" = EXCLUDED."factsAfter", note = EXCLUDED.note, snapshot = EXCLUDED.snapshot,
         "outputFactIds" = EXCLUDED."outputFactIds", "createdAt" = EXCLUDED."createdAt",
         "undoneAt" = NULL, "updatedAt" = now()`,
      [
        dream.organizationId,
        dream.botId,
        dream.id,
        readIds.length,
        dream.facts.length,
        dream.note,
        readIds,
        outputIds,
      ],
    );
  }

  private async lockBot(
    manager: EntityManager,
    organizationId: OrganizationId,
    botId: BotId,
  ): Promise<boolean> {
    const locked: unknown[] = await manager.query(
      `SELECT id FROM bot WHERE "organizationId" = $1 AND id = $2 FOR NO KEY UPDATE`,
      [organizationId, botId],
    );
    return locked.length === 1;
  }
}

/** Whether the bot's facts are exactly the ones the dream read, each as last written. */
function sameFacts(
  current: readonly { id: string; updatedAt: Date }[],
  read: readonly { id: string; updatedAt: Date }[],
): boolean {
  if (current.length !== read.length) return false;
  const stamps = new Map(read.map((fact) => [fact.id, new Date(fact.updatedAt).getTime()]));
  return current.every((fact) => stamps.get(fact.id) === new Date(fact.updatedAt).getTime());
}
