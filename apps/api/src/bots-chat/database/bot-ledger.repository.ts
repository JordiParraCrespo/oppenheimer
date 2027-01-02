import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  BotDecisionKind,
  BotDecisionOutcome,
  BotGoalEnding,
  BotId,
  BotLedgerOrigin,
  BotProvider,
  BotTurnFailure,
  BotTurnStatus,
  OrganizationId,
} from '@oppenheimer/shared';
import { freshInputTokens } from '@oppenheimer/shared/tokens';
import type { EntityManager, Repository } from 'typeorm';
import {
  APPROVED_DECISION_OUTCOMES,
  DECISION_CARD_TOOLS,
  type TurnLedgerEntry,
  UNCHOSEN_DECISION_OUTCOMES,
  UNDECIDED_CARD_STATUSES,
} from '../domain/turns/bot-ledger.policy';
import type { BotModelCall } from '../domain/turns/bot-usage.policy';
import { tokenCount } from '../domain/turns/bot-usage.policy';
import type {
  BotDecisionFigures,
  BotDecisionTimes,
  BotDecisionTotal,
  BotGoalEndTotal,
  BotLedgerRange,
  BotLedgerReader,
  BotToolDay,
  BotToolTotal,
  BotTurnTimeStats,
  BotUsageHour,
} from './bot-ledger.repository.port';
import { BotUsageOrmEntity } from './bot-usage.orm-entity';

/**
 * The bots' ledger (`1796627850050-AddBotLedger`): its writers, each called in
 * the transaction of the write that ends what it records, and its range reads.
 * Every bucket is an atomic increment, so two turns ending in one hour add up
 * whichever commits first.
 */

/** The bucket columns a write adds to what is stored, never replaces. */
const USAGE_SUMS = [
  'turns',
  'messages',
  'activeMs',
  'inputTokens',
  'outputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
]
  .map((column) => `"${column}" = bot_usage."${column}" + EXCLUDED."${column}"`)
  .join(', ');

/**
 * An ended turn's rows: its bucket of spend (its assistant messages counted
 * through `IDX_bot_message_turn`), its tools' calls from its activity lines'
 * steps, bare, and its time. In `BotTurnRepository.finish`'s transaction, after
 * the end won, so a turn is counted once.
 */
export async function recordTurnWithin(
  manager: EntityManager,
  entry: TurnLedgerEntry,
): Promise<void> {
  await manager.query(
    `INSERT INTO bot_usage
       ("organizationId", "botId", "hourStart", "origin", "status", "failure", "provider", "model",
        "turns", "messages", "activeMs", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1,
             (SELECT count(*) FROM bot_message
               WHERE "organizationId" = $1 AND "turnId" = $9 AND "role" = 'assistant'),
             $10, $11, $12, $13, $14)
     ON CONFLICT ON CONSTRAINT "PK_bot_usage" DO UPDATE SET ${USAGE_SUMS}, "updatedAt" = now()`,
    [
      entry.organizationId,
      entry.botId,
      entry.hourStart,
      entry.origin,
      entry.status,
      entry.failure,
      entry.provider,
      entry.model,
      entry.turnId,
      entry.activeMs,
      entry.freshInputTokens,
      entry.outputTokens,
      entry.cacheReadTokens,
      entry.cacheWriteTokens,
    ],
  );
  // IDX_bot_message_turn; a step's name is the engine's, which strips the MCP
  // prefix already: stripped again so a name from before that is bare too.
  await manager.query(
    `INSERT INTO bot_tool_usage ("organizationId", "botId", "hourStart", "tool", "calls", "errors")
     SELECT $1, $2, $3, called.tool, count(*), count(*) FILTER (WHERE called."isError")
       FROM (
         SELECT left(regexp_replace(s.step->>'name', '^mcp__oppenheimer__', ''), 128) AS tool,
                s.step->>'isError' = 'true' AS "isError"
           FROM bot_message m
           CROSS JOIN LATERAL jsonb_array_elements(
             CASE WHEN jsonb_typeof(m."steps") = 'array' THEN m."steps" ELSE '[]'::jsonb END
           ) AS s(step)
          WHERE m."organizationId" = $1 AND m."turnId" = $4 AND m."role" = 'activity'
       ) called
      WHERE coalesce(called.tool, '') <> ''
      GROUP BY called.tool
     ON CONFLICT ON CONSTRAINT "PK_bot_tool_usage" DO UPDATE
        SET "calls" = bot_tool_usage."calls" + EXCLUDED."calls",
            "errors" = bot_tool_usage."errors" + EXCLUDED."errors",
            "updatedAt" = now()`,
    [entry.organizationId, entry.botId, entry.hourStart, entry.turnId],
  );
  await manager.query(
    `INSERT INTO bot_turn_time
       ("turnId", "organizationId", "botId", "automationRunId", "origin", "status", "failure",
        "startedAt", "endedAt", "activeMs")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT ("turnId") DO NOTHING`,
    [
      entry.turnId,
      entry.organizationId,
      entry.botId,
      entry.automationRunId,
      entry.origin,
      entry.status,
      entry.failure,
      entry.startedAt,
      entry.endedAt,
      entry.activeMs,
    ],
  );
}

/**
 * A model call a bot made outside its turns, as origin `background` in the
 * hour it was recorded, in the transaction that records the call.
 */
export async function recordBackgroundCallWithin(
  manager: EntityManager,
  call: BotModelCall,
): Promise<void> {
  await manager.query(
    `INSERT INTO bot_usage
       ("organizationId", "botId", "hourStart", "origin", "status", "failure", "provider", "model",
        "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens")
     VALUES ($1, $2, date_trunc('hour', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
             'background', 'completed', '', $3, $4, $5, $6, $7, $8)
     ON CONFLICT ON CONSTRAINT "PK_bot_usage" DO UPDATE SET ${USAGE_SUMS}, "updatedAt" = now()`,
    [
      call.organizationId,
      call.botId,
      call.provider,
      call.model,
      freshInputTokens(call),
      call.outputTokens,
      call.cacheReadTokens,
      call.cacheWriteTokens,
    ],
  );
}

/** Each kind of card's table, and the tool its row stands for. */
const CARDS: Readonly<Record<BotDecisionKind, { table: string; tool: string }>> = {
  approval: { table: 'bot_approval', tool: '"tool"' },
  question: { table: 'bot_question', tool: `'${DECISION_CARD_TOOLS.question}'` },
  form: { table: 'bot_form', tool: `'${DECISION_CARD_TOOLS.form}'` },
};

/**
 * A card's outcome, read off its row in the transaction that just moved it
 * (`saveTransition`), once it left `pending`: written the first time, and
 * moved on when its status does (an approved call that then failed), its
 * `decidedAt` kept.
 */
export async function recordDecisionWithin(
  manager: EntityManager,
  kind: BotDecisionKind,
  card: { organizationId: OrganizationId; id: string },
): Promise<void> {
  const { table, tool } = CARDS[kind];
  await manager.query(
    `INSERT INTO bot_decision ("id", "organizationId", "botId", "kind", "tool", "outcome", "askedAt", "decidedAt")
     SELECT "id", "organizationId", "botId", $3, ${tool}, "status", "createdAt", "decidedAt"
       FROM ${table}
      WHERE "organizationId" = $1 AND "id" = $2 AND "status" <> ALL($4)
     ON CONFLICT ("id") DO UPDATE SET "outcome" = EXCLUDED."outcome", "updatedAt" = now()
      WHERE bot_decision."outcome" <> EXCLUDED."outcome"`,
    [card.organizationId, card.id, kind, UNDECIDED_CARD_STATUSES],
  );
}

/**
 * The bot's cards still waiting as its chat is cleared, as `cleared`: the
 * clear deletes them with their turns, so the clear writes their outcome, in
 * its transaction, before it deletes.
 */
export async function recordClearedCardsWithin(
  manager: EntityManager,
  organizationId: OrganizationId,
  botId: BotId,
): Promise<void> {
  const pending = (Object.keys(CARDS) as BotDecisionKind[]).map(
    (kind) =>
      `SELECT "id", "organizationId", "botId", '${kind}', ${CARDS[kind].tool}, 'cleared', "createdAt", now()
         FROM ${CARDS[kind].table}
        WHERE "organizationId" = $1 AND "botId" = $2 AND "status" = ANY($3)`,
  );
  // UQ_bot_approval_pending, UQ_bot_question_pending, UQ_bot_form_pending: one each at most.
  await manager.query(
    `INSERT INTO bot_decision ("id", "organizationId", "botId", "kind", "tool", "outcome", "askedAt", "decidedAt")
     ${pending.join(' UNION ALL ')}
     ON CONFLICT ("id") DO NOTHING`,
    [organizationId, botId, UNDECIDED_CARD_STATUSES],
  );
}

/**
 * Ends a goal: deletes its row and writes how it ended from what the row
 * held as it went (its count and spend are added in place, never from a
 * loaded copy), in one statement. Whether the goal was still there.
 */
export async function endGoalWithin(
  manager: EntityManager,
  goal: { organizationId: OrganizationId; id: string },
  ending: BotGoalEnding,
): Promise<boolean> {
  const [row]: { ended: number }[] = await manager.query(
    `WITH gone AS (
       DELETE FROM bot_goal WHERE "organizationId" = $1 AND "id" = $2
       RETURNING "id", "organizationId", "botId", "continuations", "tokensUsed", "createdAt"
     ), kept AS (
       INSERT INTO bot_goal_end
         ("goalId", "organizationId", "botId", "ending", "continuations", "tokensUsed", "startedAt", "endedAt")
       SELECT "id", "organizationId", "botId", $3, "continuations", "tokensUsed", "createdAt", now() FROM gone
       ON CONFLICT ("goalId") DO NOTHING
     )
     SELECT count(*)::int AS ended FROM gone`,
    [goal.organizationId, goal.id, ending],
  );
  return (row?.ended ?? 0) > 0;
}

/**
 * Ends, as `cleared`, the goal a clear of the console chat takes with it: one
 * set by a turn of that chat, which `FK_bot_goal_origin_turn` deletes with the
 * turn. It is ended here, before the turns go, so the clear decides the ending
 * rather than leaving it to the cascade. A goal set from a channel's chat stays.
 */
export async function endClearedGoalWithin(
  manager: EntityManager,
  organizationId: OrganizationId,
  botId: BotId,
): Promise<void> {
  // UQ_bot_goal_bot: the bot's one goal, under the lock a goal's end takes.
  const [goal]: { id: string }[] = await manager.query(
    `SELECT g."id" FROM bot_goal g
       JOIN bot_turn t ON t."organizationId" = g."organizationId" AND t."id" = g."originTurnId"
      WHERE g."organizationId" = $1 AND g."botId" = $2 AND t."conversationId" = $2
      FOR UPDATE OF g`,
    [organizationId, botId],
  );
  if (goal) await endGoalWithin(manager, { organizationId, id: goal.id }, 'cleared');
}

/**
 * Starts of the range, as SQL over `$2` (zone), `$3` (first day) and `$4` (last
 * day): the local midnight that starts `from` and the one after `to`.
 */
const FROM = `($3::date)::timestamp AT TIME ZONE $2`;
const TO = `($4::date + 1)::timestamp AT TIME ZONE $2`;

type Row = Record<string, unknown>;
type BotRow = Row & { botId: BotId };

/**
 * The ledger's range reads, one statement each, through each table's
 * `(organizationId, <time>)` index, or its `(organizationId, botId, <time>)`
 * one for a bot. A turn, a card and a goal count in the range they ended in.
 */
@Injectable()
export class BotLedgerRepository implements BotLedgerReader {
  constructor(
    @InjectRepository(BotUsageOrmEntity)
    private readonly usage: Repository<BotUsageOrmEntity>,
  ) {}

  async usageByHour(range: BotLedgerRange): Promise<BotUsageHour[]> {
    const rows = await this.read<BotRow>(
      range,
      `SELECT "botId", "hourStart", to_char("hourStart" AT TIME ZONE $2, 'YYYY-MM-DD') AS "day",
              "origin", "status", "failure", "provider", "model", "turns", "messages", "activeMs",
              "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"
         FROM bot_usage
        WHERE "organizationId" = $1 AND "hourStart" >= ${FROM} AND "hourStart" < ${TO} :bot
        ORDER BY "hourStart", "botId"`,
    );
    return rows.map((row) => ({
      botId: row.botId,
      hourStart: new Date(String(row.hourStart)).getTime(),
      day: String(row.day),
      origin: String(row.origin) as BotLedgerOrigin,
      status: String(row.status) as BotTurnStatus,
      failure: row.failure ? (String(row.failure) as BotTurnFailure) : null,
      provider: String(row.provider) as BotProvider,
      model: String(row.model),
      turns: tokenCount(row.turns),
      messages: tokenCount(row.messages),
      activeMs: tokenCount(row.activeMs),
      inputTokens: tokenCount(row.inputTokens),
      outputTokens: tokenCount(row.outputTokens),
      cacheReadTokens: tokenCount(row.cacheReadTokens),
      cacheWriteTokens: tokenCount(row.cacheWriteTokens),
    }));
  }

  async toolTotals(range: BotLedgerRange): Promise<BotToolTotal[]> {
    const rows = await this.read<BotRow>(
      range,
      `SELECT "botId", "tool", sum("calls") AS "calls", sum("errors") AS "errors"
         FROM bot_tool_usage
        WHERE "organizationId" = $1 AND "hourStart" >= ${FROM} AND "hourStart" < ${TO} :bot
        GROUP BY "botId", "tool"
        ORDER BY "botId", "tool"`,
    );
    return rows.map((row) => ({
      botId: row.botId,
      tool: String(row.tool),
      calls: tokenCount(row.calls),
      errors: tokenCount(row.errors),
    }));
  }

  async toolsByDay(range: BotLedgerRange): Promise<BotToolDay[]> {
    const rows = await this.read(
      range,
      `SELECT to_char("hourStart" AT TIME ZONE $2, 'YYYY-MM-DD') AS "day", "tool",
              sum("calls") AS "calls", sum("errors") AS "errors"
         FROM bot_tool_usage
        WHERE "organizationId" = $1 AND "hourStart" >= ${FROM} AND "hourStart" < ${TO} :bot
        GROUP BY 1, "tool"
        ORDER BY 1, "tool"`,
    );
    return rows.map((row) => ({
      day: String(row.day),
      tool: String(row.tool),
      calls: tokenCount(row.calls),
      errors: tokenCount(row.errors),
    }));
  }

  async turnTimes(range: BotLedgerRange): Promise<BotTurnTimeStats[]> {
    const rows = await this.read<BotRow>(
      range,
      `SELECT "botId", count(*) AS "turns",
              percentile_cont(0.5) WITHIN GROUP (ORDER BY "activeMs") AS "medianMs",
              percentile_cont(0.75) WITHIN GROUP (ORDER BY "activeMs") AS "p75Ms"
         FROM bot_turn_time
        WHERE "organizationId" = $1 AND "endedAt" >= ${FROM} AND "endedAt" < ${TO}
          AND "startedAt" IS NOT NULL :bot
        GROUP BY "botId"
        ORDER BY "botId"`,
    );
    return rows.map((row) => ({
      botId: row.botId,
      turns: tokenCount(row.turns),
      medianMs: tokenCount(row.medianMs),
      p75Ms: tokenCount(row.p75Ms),
    }));
  }

  async decisions(range: BotLedgerRange): Promise<BotDecisionTotal[]> {
    const rows = await this.read<BotRow>(
      range,
      `SELECT "botId", "kind", "tool", "outcome", count(*) AS "count",
              percentile_cont(0.5) WITHIN GROUP (
                ORDER BY greatest(0, extract(epoch FROM "decidedAt" - "askedAt") * 1000)
              ) AS "medianDecideMs"
         FROM bot_decision
        WHERE "organizationId" = $1 AND "decidedAt" >= ${FROM} AND "decidedAt" < ${TO} :bot
        GROUP BY "botId", "kind", "tool", "outcome"
        ORDER BY "botId", "kind", "tool", "outcome"`,
    );
    return rows.map((row) => ({
      botId: row.botId,
      kind: String(row.kind) as BotDecisionKind,
      tool: String(row.tool),
      outcome: String(row.outcome) as BotDecisionOutcome,
      count: tokenCount(row.count),
      medianDecideMs: tokenCount(row.medianDecideMs),
    }));
  }

  async decisionTimes(range: BotLedgerRange): Promise<BotDecisionTimes> {
    const decided = `"outcome" <> ALL($5)`;
    const rows = await this.read(
      range,
      `SELECT "botId", "kind", "tool", GROUPING("botId") AS "all", count(*) AS "asked",
              count(*) FILTER (WHERE "outcome" = ANY($6)) AS "approved",
              count(*) FILTER (WHERE ${decided}) AS "decided",
              percentile_cont(0.5) WITHIN GROUP (ORDER BY "ms") FILTER (WHERE ${decided}) AS "medianMs",
              percentile_cont(0.75) WITHIN GROUP (ORDER BY "ms") FILTER (WHERE ${decided}) AS "p75Ms"
         FROM (
           SELECT *, greatest(0, extract(epoch FROM "decidedAt" - "askedAt") * 1000) AS "ms"
             FROM bot_decision
            WHERE "organizationId" = $1 AND "decidedAt" >= ${FROM} AND "decidedAt" < ${TO} :bot
         ) card
        GROUP BY GROUPING SETS (("botId", "kind", "tool"), ())
        ORDER BY "all" DESC, "botId", "kind", "tool"`,
      [UNCHOSEN_DECISION_OUTCOMES, APPROVED_DECISION_OUTCOMES],
    );
    const ms = (value: unknown) =>
      value === null || value === undefined ? null : tokenCount(value);
    const figures = (row: Record<string, unknown>): BotDecisionFigures => ({
      asked: tokenCount(row.asked),
      approved: tokenCount(row.approved),
      decided: tokenCount(row.decided),
      medianDecideMs: ms(row.medianMs),
      p75DecideMs: ms(row.p75Ms),
    });
    // The empty grouping set always answers, with zeros over an empty range.
    const total = rows.find((row) => Number(row.all) === 1);
    return {
      range: total
        ? figures(total)
        : { asked: 0, approved: 0, decided: 0, medianDecideMs: null, p75DecideMs: null },
      byTool: rows
        .filter((row): row is BotRow => Number(row.all) !== 1)
        .map((row) => ({
          botId: row.botId,
          kind: String(row.kind) as BotDecisionKind,
          tool: String(row.tool),
          ...figures(row),
        })),
    };
  }

  async goalEnds(range: BotLedgerRange): Promise<BotGoalEndTotal[]> {
    const rows = await this.read<BotRow>(
      range,
      `SELECT "botId", "ending", count(*) AS "goals", sum("continuations") AS "continuations",
              sum("tokensUsed") AS "tokensUsed"
         FROM bot_goal_end
        WHERE "organizationId" = $1 AND "endedAt" >= ${FROM} AND "endedAt" < ${TO} :bot
        GROUP BY "botId", "ending"
        ORDER BY "botId", "ending"`,
    );
    return rows.map((row) => ({
      botId: row.botId,
      ending: String(row.ending) as BotGoalEnding,
      goals: tokenCount(row.goals),
      continuations: tokenCount(row.continuations),
      tokensUsed: tokenCount(row.tokensUsed),
    }));
  }

  /** `sql` over the range (`$1` to `$4`), `handed` from `$5`, and `:bot` for one bot's rows alone. */
  private async read<Read extends Row = Row>(
    range: BotLedgerRange,
    sql: string,
    handed: readonly unknown[] = [],
  ): Promise<Read[]> {
    if (range.from > range.to) return [];
    const params: unknown[] = [
      range.organizationId,
      range.timeZone,
      range.from,
      range.to,
      ...handed,
    ];
    if (range.botId) params.push(range.botId);
    const oneBot = range.botId ? `AND "botId" = $${params.length}` : '';
    return this.usage.query(
      sql.replace(':bot', () => oneBot),
      params,
    );
  }
}
