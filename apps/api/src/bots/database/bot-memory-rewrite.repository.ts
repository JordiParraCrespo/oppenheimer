import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { BotRef } from './bot-chat-state.repository.port';
import { positionByDate } from './bot-memory-fact.orm-entity';
import type {
  BotMemoryRewriteRepositoryPort,
  RewrittenFact,
} from './bot-memory-rewrite.repository.port';

/** Between the places of facts of one instant, or no line could go between them; 500 of them stay within a microsecond. */
const SAME_INSTANT_GAP_SECONDS = '0.000000001';

/** At most `BOT_MEMORY_FACTS_MAX` rows a bot, by their key or IDX_bot_memory_fact_bot. */
@Injectable()
export class BotMemoryRewriteRepository implements BotMemoryRewriteRepositoryPort {
  async swapWithin(
    manager: EntityManager,
    { organizationId, botId }: BotRef,
    replaced: readonly string[],
    facts: readonly RewrittenFact[],
  ): Promise<void> {
    await manager.query(
      `DELETE FROM bot_memory_fact
        WHERE "organizationId" = $1 AND "botId" = $2 AND id = ANY($3::uuid[]) AND id <> ALL($4::uuid[])`,
      [organizationId, botId, replaced, facts.map((fact) => fact.id)],
    );
    await manager.query(
      `INSERT INTO bot_memory_fact (id, "organizationId", "botId", content, source, tier, scope, "createdAt", "updatedAt", position)
       SELECT n.id, $1, $2, n.content, 'bot', n.tier, n.scope, n."createdAt", now(),
              ${positionByDate('n."createdAt"')} - n.nth * ${SAME_INSTANT_GAP_SECONDS}
         FROM unnest($3::uuid[], $4::varchar[], $5::varchar[], $6::varchar[], $7::timestamptz[])
           WITH ORDINALITY AS n(id, content, tier, scope, "createdAt", nth)
       ON CONFLICT (id) DO UPDATE SET "createdAt" = EXCLUDED."createdAt"
        WHERE bot_memory_fact."organizationId" = $1 AND bot_memory_fact."botId" = $2`,
      [
        organizationId,
        botId,
        facts.map((fact) => fact.id),
        facts.map((fact) => fact.content),
        facts.map((fact) => fact.tier),
        facts.map((fact) => fact.scope),
        facts.map((fact) => fact.createdAt.toISOString()),
      ],
    );
  }

  async takeBackWithin(
    manager: EntityManager,
    { organizationId, botId }: BotRef,
    ids: readonly string[],
  ): Promise<void> {
    await manager.query(
      `DELETE FROM bot_memory_fact
        WHERE "organizationId" = $1 AND "botId" = $2 AND id = ANY($3::uuid[]) AND source = 'bot'`,
      [organizationId, botId, ids],
    );
  }

  async restoreWithin(
    manager: EntityManager,
    { organizationId, botId }: BotRef,
    rows: string,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO bot_memory_fact (id, "organizationId", "botId", content, source, tier, scope, "createdAt", "updatedAt", position)
       SELECT (e->>'id')::uuid, $1, $2, e->>'content', e->>'source', e->>'tier', e->>'scope',
              (e->>'createdAt')::timestamptz, (e->>'updatedAt')::timestamptz,
              -- A dream from before facts had a place has none in its snapshot.
              coalesce((e->>'position')::numeric,
                       ${positionByDate(`(e->>'createdAt')::timestamptz`)} + nth * ${SAME_INSTANT_GAP_SECONDS})
         FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS snapshot(e, nth)
       ON CONFLICT (id) DO UPDATE SET "createdAt" = EXCLUDED."createdAt"
        WHERE bot_memory_fact."organizationId" = $1 AND bot_memory_fact."botId" = $2`,
      [organizationId, botId, rows],
    );
  }

  async trimWithin(
    manager: EntityManager,
    { organizationId, botId }: BotRef,
    max: number,
  ): Promise<void> {
    await manager.query(
      `DELETE FROM bot_memory_fact WHERE id IN (
         SELECT id FROM bot_memory_fact
          WHERE "organizationId" = $1 AND "botId" = $2 AND tier = 'log' AND source = 'bot'
          ORDER BY "createdAt", id
          LIMIT greatest((SELECT count(*) FROM bot_memory_fact
                           WHERE "organizationId" = $1 AND "botId" = $2) - $3, 0))`,
      [organizationId, botId, max],
    );
  }
}
