import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The bots' ledger: what a bot's turns, cards and goals leave behind when they
 * end, counts and outcomes only, nothing of the conversation. A bot's chat
 * tables are its working state: clearing the chat deletes its turns, cards,
 * messages and model calls, and a goal's row goes when the goal ends. A range
 * read over them undercounts after every clear; these rows are kept.
 *
 * - `bot_usage`: one bucket per bot, UTC hour, origin, status, failure,
 *   provider and model, the hour a turn ended in (as the sessions' meters
 *   bucket by hour, so a reader's local day sums from hours). `turns`,
 *   `messages` (the turn's assistant rows in the chat, not model responses,
 *   so a bot's figure is drawn beside a session's, never summed with it),
 *   `activeMs` and tokens. `inputTokens` is FRESH input, the sessions'
 *   convention: a bot turn's own `inputTokens` counts its cache reads and
 *   writes in, and the ledger subtracts them. A model call outside a turn (a
 *   goal's review, a summary, a dream) is origin `background` with no turn.
 *   `failure` is the turn's closed reason, `''` unless it failed, since a key
 *   cannot hold a null.
 * - `bot_tool_usage`: calls and errors per bot, hour and tool, from the steps
 *   of the turn's activity lines. A bot's tools are its own and are recorded
 *   bare (the engine strips `mcp__oppenheimer__`).
 * - `bot_turn_time`: one row per ended turn, keyed by the turn's id with no
 *   foreign key to `bot_turn`, so it outlives the turn: a turn's time for its
 *   median, and a routine run's outcome by `automationRunId`, which the run
 *   history reads once a clear has nulled `automation_run."botTurnId"`. No
 *   foreign key to `automation_run` either: runs are purged at 180 days by
 *   their own retention and the ledger row outlives that; the run side joins.
 * - `bot_decision`: one row per approval, card of questions or form, keyed by
 *   the card's id (no foreign key: the card goes with a clear), written as it
 *   leaves `pending` and updated if its outcome moves on (an approved call
 *   that then fails); `cleared` for a card still waiting when its chat is
 *   cleared, written by the clear.
 * - `bot_goal_end`: one row per goal that ended, keyed by the goal's id, with
 *   how it ended, its continuations and tokens, and when it started and ended.
 *
 * Buckets are written as atomic increments (`INSERT … ON CONFLICT DO UPDATE
 * SET x = x + EXCLUDED.x`), each in the transaction of the write that ends
 * the turn, card or goal (or records the call), so a rollback takes both back.
 * A steer folded into a running turn never ends on its own and is not counted.
 *
 * Tenancy and lifecycle: every row carries its bot's workspace and references
 * `bot` on `UQ_bot_organization_id`, so it can never name another workspace's
 * bot, and goes when the bot is deleted (which ends its history), never with
 * the chat. Growth: an hour's buckets per working bot, one row per turn, card
 * and goal; kept for the bot's life, with no retention of their own.
 * `bot_turn_time` is the one that grows fastest, and is a partitioning
 * candidate by `endedAt` if it ever reaches tens of millions of rows.
 *
 * The enum lists mirror the sources' checks (`CHK_bot_turn_origin`,
 * `CHK_bot_turn_failure`, `CHK_bot_turn_provider`): a write here rides in the
 * turn's end, so a value the source allows and the ledger refuses would fail
 * the end itself. `bot-ledger.integration.spec.ts` holds them in step.
 *
 * Backfill: from the rows still held, the turns that ended (skipping a steer
 * folded into another turn: `steer`, never started, `completed`), their
 * messages' steps, the model calls and the cards that left `pending`. Goals
 * that already ended are gone with their rows and cannot be backfilled.
 *
 * Access patterns and the index that serves each:
 *   Q1 upsert one bucket (bot, hour, key)               → PK_bot_usage / PK_bot_tool_usage
 *   Q2 a workspace's buckets over a range of hours      → IDX_bot_usage_hour / IDX_bot_tool_usage_hour
 *   Q3 a workspace's turns, cards, goal ends in a range → IDX_bot_turn_time_ended / IDX_bot_decision_decided / IDX_bot_goal_end_ended
 *   Q4 one bot's rows in a range; its delete cascading  → the PKs and IDX_*_bot ("organizationId", "botId" lead)
 *   Q5 a routine run's outcome by its run's id          → IDX_bot_turn_time_automation_run
 *   Q6 a card's row by its id, as it moves on           → PK_bot_decision
 */
export class AddBotLedger1796627850050 implements MigrationInterface {
  name = 'AddBotLedger1796627850050';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "bot_usage" (
        "organizationId"   uuid NOT NULL,
        "botId"            uuid NOT NULL,
        "hourStart"        TIMESTAMP WITH TIME ZONE NOT NULL,
        "origin"           varchar(16) NOT NULL,
        "status"           varchar(16) NOT NULL,
        "failure"          varchar(16) NOT NULL DEFAULT '',
        "provider"         varchar(16) NOT NULL,
        "model"            varchar(128) NOT NULL,
        "turns"            integer NOT NULL DEFAULT 0,
        "messages"         integer NOT NULL DEFAULT 0,
        "activeMs"         bigint NOT NULL DEFAULT 0,
        "inputTokens"      bigint NOT NULL DEFAULT 0,
        "outputTokens"     bigint NOT NULL DEFAULT 0,
        "cacheReadTokens"  bigint NOT NULL DEFAULT 0,
        "cacheWriteTokens" bigint NOT NULL DEFAULT 0,
        "createdAt"        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt"        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_usage" PRIMARY KEY
          ("organizationId", "botId", "hourStart", "origin", "status", "failure", "provider", "model"),
        CONSTRAINT "FK_bot_usage_bot"
          FOREIGN KEY ("organizationId", "botId") REFERENCES "bot"("organizationId", "id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "CHK_bot_usage_origin" CHECK ("origin" IN ('message', 'approval', 'question', 'routine', 'subscription', 'goal', 'loop', 'telegram', 'whatsapp', 'slack', 'github', 'check_back', 'background')),
        CONSTRAINT "CHK_bot_usage_status" CHECK ("status" IN ('completed', 'cancelled', 'failed')),
        CONSTRAINT "CHK_bot_usage_failure" CHECK (
          ("status" = 'failed') = ("failure" <> '')
          AND ("failure" = '' OR "failure" IN ('rate_limit', 'usage_limit', 'credential', 'refused', 'unavailable', 'context', 'time_limit', 'step_limit', 'stalled', 'loop', 'interrupted', 'storage', 'other'))
        ),
        CONSTRAINT "CHK_bot_usage_provider" CHECK ("provider" IN ('anthropic', 'glm', 'openai', 'chatgpt', 'xai', 'gemini')),
        CONSTRAINT "CHK_bot_usage_model" CHECK (char_length("model") > 0),
        CONSTRAINT "CHK_bot_usage_counts" CHECK (
          "turns" >= 0 AND "messages" >= 0 AND "activeMs" >= 0 AND "inputTokens" >= 0
          AND "outputTokens" >= 0 AND "cacheReadTokens" >= 0 AND "cacheWriteTokens" >= 0
        ),
        CONSTRAINT "CHK_bot_usage_hour" CHECK (date_trunc('hour', "hourStart" AT TIME ZONE 'UTC') = "hourStart" AT TIME ZONE 'UTC')
      )
    `);
    // Q2: the tenant, then the range.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_usage_hour" ON "bot_usage" ("organizationId", "hourStart")`,
    );

    await queryRunner.query(`
      CREATE TABLE "bot_tool_usage" (
        "organizationId" uuid NOT NULL,
        "botId"          uuid NOT NULL,
        "hourStart"      TIMESTAMP WITH TIME ZONE NOT NULL,
        "tool"           varchar(128) NOT NULL,
        "calls"          integer NOT NULL DEFAULT 0,
        "errors"         integer NOT NULL DEFAULT 0,
        "createdAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_tool_usage" PRIMARY KEY ("organizationId", "botId", "hourStart", "tool"),
        CONSTRAINT "FK_bot_tool_usage_bot"
          FOREIGN KEY ("organizationId", "botId") REFERENCES "bot"("organizationId", "id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "CHK_bot_tool_usage_tool" CHECK (char_length("tool") > 0),
        CONSTRAINT "CHK_bot_tool_usage_counts" CHECK ("calls" >= 0 AND "errors" >= 0 AND "errors" <= "calls"),
        CONSTRAINT "CHK_bot_tool_usage_hour" CHECK (date_trunc('hour', "hourStart" AT TIME ZONE 'UTC') = "hourStart" AT TIME ZONE 'UTC')
      )
    `);
    // Q2: the tenant, then the range.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_tool_usage_hour" ON "bot_tool_usage" ("organizationId", "hourStart")`,
    );

    await queryRunner.query(`
      CREATE TABLE "bot_turn_time" (
        "turnId"          uuid NOT NULL,
        "organizationId"  uuid NOT NULL,
        "botId"           uuid NOT NULL,
        "automationRunId" uuid,
        "origin"          varchar(16) NOT NULL,
        "status"          varchar(16) NOT NULL,
        "failure"         varchar(16) NOT NULL DEFAULT '',
        "startedAt"       TIMESTAMP WITH TIME ZONE,
        "endedAt"         TIMESTAMP WITH TIME ZONE NOT NULL,
        "activeMs"        bigint NOT NULL DEFAULT 0,
        "createdAt"       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_turn_time" PRIMARY KEY ("turnId"),
        CONSTRAINT "FK_bot_turn_time_bot"
          FOREIGN KEY ("organizationId", "botId") REFERENCES "bot"("organizationId", "id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "CHK_bot_turn_time_origin" CHECK ("origin" IN ('message', 'approval', 'question', 'routine', 'subscription', 'goal', 'loop', 'telegram', 'whatsapp', 'slack', 'github', 'check_back')),
        CONSTRAINT "CHK_bot_turn_time_status" CHECK ("status" IN ('completed', 'cancelled', 'failed')),
        CONSTRAINT "CHK_bot_turn_time_failure" CHECK (
          ("status" = 'failed') = ("failure" <> '')
          AND ("failure" = '' OR "failure" IN ('rate_limit', 'usage_limit', 'credential', 'refused', 'unavailable', 'context', 'time_limit', 'step_limit', 'stalled', 'loop', 'interrupted', 'storage', 'other'))
        ),
        CONSTRAINT "CHK_bot_turn_time_active" CHECK ("activeMs" >= 0 AND ("startedAt" IS NOT NULL OR "activeMs" = 0))
      )
    `);
    // Q4 and the bot's foreign key: the tenant, the bot, then the range.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_turn_time_bot" ON "bot_turn_time" ("organizationId", "botId", "endedAt")`,
    );
    // Q3: the tenant, then the range.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_turn_time_ended" ON "bot_turn_time" ("organizationId", "endedAt")`,
    );
    // Q5: a routine's turns only, newest first.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_turn_time_automation_run" ON "bot_turn_time" ("organizationId", "automationRunId", "endedAt") WHERE "automationRunId" IS NOT NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE "bot_decision" (
        "id"             uuid NOT NULL,
        "organizationId" uuid NOT NULL,
        "botId"          uuid NOT NULL,
        "kind"           varchar(16) NOT NULL,
        "tool"           varchar(128) NOT NULL,
        "outcome"        varchar(16) NOT NULL,
        "askedAt"        TIMESTAMP WITH TIME ZONE NOT NULL,
        "decidedAt"      TIMESTAMP WITH TIME ZONE NOT NULL,
        "createdAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_decision" PRIMARY KEY ("id"),
        CONSTRAINT "FK_bot_decision_bot"
          FOREIGN KEY ("organizationId", "botId") REFERENCES "bot"("organizationId", "id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "CHK_bot_decision_tool" CHECK (char_length("tool") > 0),
        CONSTRAINT "CHK_bot_decision_outcome" CHECK (
          ("kind" = 'approval' AND "outcome" IN ('approved', 'denied', 'expired', 'failed', 'cleared'))
          OR ("kind" = 'question' AND "outcome" IN ('answered', 'dismissed', 'expired', 'cleared'))
          OR ("kind" = 'form' AND "outcome" IN ('submitted', 'dismissed', 'expired', 'cleared'))
        )
      )
    `);
    // Q4 and the bot's foreign key.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_decision_bot" ON "bot_decision" ("organizationId", "botId", "decidedAt")`,
    );
    // Q3.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_decision_decided" ON "bot_decision" ("organizationId", "decidedAt")`,
    );

    await queryRunner.query(`
      CREATE TABLE "bot_goal_end" (
        "goalId"         uuid NOT NULL,
        "organizationId" uuid NOT NULL,
        "botId"          uuid NOT NULL,
        "ending"         varchar(16) NOT NULL,
        "continuations"  integer NOT NULL DEFAULT 0,
        "tokensUsed"     bigint NOT NULL DEFAULT 0,
        "startedAt"      TIMESTAMP WITH TIME ZONE NOT NULL,
        "endedAt"        TIMESTAMP WITH TIME ZONE NOT NULL,
        "createdAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_goal_end" PRIMARY KEY ("goalId"),
        CONSTRAINT "FK_bot_goal_end_bot"
          FOREIGN KEY ("organizationId", "botId") REFERENCES "bot"("organizationId", "id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "CHK_bot_goal_end_ending" CHECK ("ending" IN ('met', 'stopped', 'cleared', 'exhausted', 'replaced')),
        CONSTRAINT "CHK_bot_goal_end_counts" CHECK ("continuations" >= 0 AND "tokensUsed" >= 0)
      )
    `);
    // Q4 and the bot's foreign key.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_goal_end_bot" ON "bot_goal_end" ("organizationId", "botId", "endedAt")`,
    );
    // Q3.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_goal_end_ended" ON "bot_goal_end" ("organizationId", "endedAt")`,
    );

    await this.backfill(queryRunner);
  }

  /**
   * The ledger from the rows still held. The live writers
   * (`bot-ledger.repository.ts`) compute the same rows one turn, card or call
   * at a time; this is their SQL over every row, frozen as of this migration.
   */
  private async backfill(queryRunner: QueryRunner): Promise<void> {
    // The turns that ended on their own: a steer a running turn took never ran
    // and ended empty (or was deleted), its message moved into that turn.
    await queryRunner.query(`
      CREATE TEMPORARY TABLE "ledger_turn" ON COMMIT DROP AS
      SELECT t."id", t."organizationId", t."botId", t."origin", t."status",
             CASE WHEN t."status" = 'failed' THEN coalesce(t."failure", 'other') ELSE '' END AS "failure",
             t."provider", t."model", t."sourceKey", t."startedAt",
             coalesce(t."endedAt", t."updatedAt") AS "endedAt",
             date_trunc('hour', coalesce(t."endedAt", t."updatedAt") AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS "hourStart",
             CASE WHEN t."startedAt" IS NULL THEN 0
                  ELSE greatest(0, (extract(epoch FROM coalesce(t."endedAt", t."updatedAt") - t."startedAt") * 1000)::bigint)
             END AS "activeMs",
             greatest(0, t."inputTokens" - t."cacheReadTokens" - t."cacheWriteTokens") AS "inputTokens",
             t."outputTokens", t."cacheReadTokens", t."cacheWriteTokens"
        FROM "bot_turn" t
       WHERE t."status" IN ('completed', 'cancelled', 'failed')
         AND NOT (t."steer" AND t."startedAt" IS NULL AND t."status" = 'completed')
    `);
    await queryRunner.query(`
      INSERT INTO "bot_usage"
        ("organizationId", "botId", "hourStart", "origin", "status", "failure", "provider", "model",
         "turns", "messages", "activeMs", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens")
      SELECT t."organizationId", t."botId", t."hourStart", t."origin", t."status", t."failure", t."provider", t."model",
             count(*), coalesce(sum(m."messages"), 0), sum(t."activeMs"), sum(t."inputTokens"),
             sum(t."outputTokens"), sum(t."cacheReadTokens"), sum(t."cacheWriteTokens")
        FROM "ledger_turn" t
        LEFT JOIN LATERAL (
          SELECT count(*) AS "messages" FROM "bot_message" m
           WHERE m."organizationId" = t."organizationId" AND m."turnId" = t."id" AND m."role" = 'assistant'
        ) m ON true
       GROUP BY 1, 2, 3, 4, 5, 6, 7, 8
    `);
    await queryRunner.query(`
      INSERT INTO "bot_usage"
        ("organizationId", "botId", "hourStart", "origin", "status", "failure", "provider", "model",
         "turns", "messages", "activeMs", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens")
      SELECT c."organizationId", c."botId",
             date_trunc('hour', c."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
             'background', 'completed', '', c."provider", c."model", 0, 0, 0,
             sum(greatest(0, c."inputTokens" - c."cacheReadTokens" - c."cacheWriteTokens")),
             sum(c."outputTokens"), sum(c."cacheReadTokens"), sum(c."cacheWriteTokens")
        FROM "bot_model_call" c
       GROUP BY 1, 2, 3, 7, 8
    `);
    await queryRunner.query(`
      INSERT INTO "bot_tool_usage" ("organizationId", "botId", "hourStart", "tool", "calls", "errors")
      SELECT t."organizationId", t."botId", t."hourStart",
             left(regexp_replace(s.step->>'name', '^mcp__oppenheimer__', ''), 128),
             count(*), count(*) FILTER (WHERE s.step->>'isError' = 'true')
        FROM "ledger_turn" t
        JOIN "bot_message" m
          ON m."organizationId" = t."organizationId" AND m."turnId" = t."id" AND m."role" = 'activity'
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(m."steps") = 'array' THEN m."steps" ELSE '[]'::jsonb END
        ) AS s(step)
       WHERE coalesce(regexp_replace(s.step->>'name', '^mcp__oppenheimer__', ''), '') <> ''
       GROUP BY 1, 2, 3, 4
    `);
    await queryRunner.query(`
      INSERT INTO "bot_turn_time"
        ("turnId", "organizationId", "botId", "automationRunId", "origin", "status", "failure",
         "startedAt", "endedAt", "activeMs")
      SELECT t."id", t."organizationId", t."botId",
             CASE WHEN t."sourceKey" ~* '^automation-run:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  THEN split_part(t."sourceKey", ':', 3)::uuid END,
             t."origin", t."status", t."failure", t."startedAt", t."endedAt", t."activeMs"
        FROM "ledger_turn" t
    `);
    await queryRunner.query(`DROP TABLE "ledger_turn"`);
    await queryRunner.query(`
      INSERT INTO "bot_decision" ("id", "organizationId", "botId", "kind", "tool", "outcome", "askedAt", "decidedAt")
      SELECT "id", "organizationId", "botId", 'approval', "tool", "status", "createdAt", "decidedAt"
        FROM "bot_approval" WHERE "status" <> 'pending'
      UNION ALL
      SELECT "id", "organizationId", "botId", 'question', 'ask_user', "status", "createdAt", "decidedAt"
        FROM "bot_question" WHERE "status" <> 'pending'
      UNION ALL
      SELECT "id", "organizationId", "botId", 'form', 'ask_form', "status", "createdAt", "decidedAt"
        FROM "bot_form" WHERE "status" <> 'pending'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_bot_goal_end_ended"`);
    await queryRunner.query(`DROP INDEX "IDX_bot_goal_end_bot"`);
    await queryRunner.query(`DROP TABLE "bot_goal_end"`);
    await queryRunner.query(`DROP INDEX "IDX_bot_decision_decided"`);
    await queryRunner.query(`DROP INDEX "IDX_bot_decision_bot"`);
    await queryRunner.query(`DROP TABLE "bot_decision"`);
    await queryRunner.query(`DROP INDEX "IDX_bot_turn_time_automation_run"`);
    await queryRunner.query(`DROP INDEX "IDX_bot_turn_time_ended"`);
    await queryRunner.query(`DROP INDEX "IDX_bot_turn_time_bot"`);
    await queryRunner.query(`DROP TABLE "bot_turn_time"`);
    await queryRunner.query(`DROP INDEX "IDX_bot_tool_usage_hour"`);
    await queryRunner.query(`DROP TABLE "bot_tool_usage"`);
    await queryRunner.query(`DROP INDEX "IDX_bot_usage_hour"`);
    await queryRunner.query(`DROP TABLE "bot_usage"`);
  }
}
