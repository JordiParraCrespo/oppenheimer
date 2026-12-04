import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * What a runner meters of each session off its agent's own transcript
 * (`usage.reported`, `@oppenheimer/shared/protocol`): tokens per model, calls
 * per tool, and the plan's limits as the agent reports them.
 *
 * `session_token_usage` and `session_tool_usage` hold one row per bucket: a
 * transcript file (`source`, a conversation or a subagent's own file), an hour
 * and a model or a tool. Each row is a **running total** the runner resends
 * whole; the write keeps the greater of what is stored and what arrived,
 * column by column, so a resent, replayed or re-read report never counts
 * twice. Tenant data reached through `UQ_work_session_organization_id`, so a
 * row can never name another workspace's session, and cascaded away with it.
 * They grow by an hour's buckets per working session (a few rows), kept as
 * long as the session: no retention of their own.
 *
 * `plan_limit_sample` is one reading of a plan window (`five_hour`,
 * `seven_day`) on one host for one agent, the account's figure rather than a
 * session's (every session on the account moves it). The analytics read
 * splits a window's rise among the sessions that worked. A reading is a fact
 * with no later state, so the table is append-only (no `updatedAt`), and a
 * reading sent twice lands once on its key. Retention: 400 days, past the
 * longest range a read asks for, deleted by the write path for the host it
 * writes (`SessionMeterRepository`).
 *
 * Access patterns and the index that serves each:
 *   Q1 upsert one bucket (session, source, hour, model|tool) → PK_session_token_usage / PK_session_tool_usage
 *   Q2 a workspace's buckets over a range of hours         → IDX_session_token_usage_hour / IDX_session_tool_usage_hour
 *   Q3 a session's delete cascading to its buckets         → the PKs ("organizationId", "sessionId" lead)
 *   Q4 a workspace's window readings over a range          → IDX_plan_limit_sample_organization
 *   Q5 insert one reading; retention for one host          → PK_plan_limit_sample ("hostId" leads)
 *   Q6 a host's delete cascading to its readings           → PK_plan_limit_sample
 */
export class AddSessionMeter1796383042640 implements MigrationInterface {
  name = 'AddSessionMeter1796383042640';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "session_token_usage" (
        "organizationId"   uuid NOT NULL,
        "sessionId"        uuid NOT NULL,
        "source"           varchar(128) NOT NULL,
        "hourStart"        TIMESTAMP WITH TIME ZONE NOT NULL,
        "model"            varchar(64) NOT NULL,
        "messages"         integer NOT NULL DEFAULT 0,
        "inputTokens"      bigint NOT NULL DEFAULT 0,
        "outputTokens"     bigint NOT NULL DEFAULT 0,
        "cacheReadTokens"  bigint NOT NULL DEFAULT 0,
        "cacheWriteTokens" bigint NOT NULL DEFAULT 0,
        "createdAt"        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt"        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_session_token_usage" PRIMARY KEY ("organizationId", "sessionId", "source", "hourStart", "model"),
        CONSTRAINT "FK_session_token_usage_session"
          FOREIGN KEY ("organizationId", "sessionId") REFERENCES "work_session"("organizationId", "id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "CHK_session_token_usage_counts" CHECK (
          "messages" >= 0 AND "inputTokens" >= 0 AND "outputTokens" >= 0
          AND "cacheReadTokens" >= 0 AND "cacheWriteTokens" >= 0
        ),
        CONSTRAINT "CHK_session_token_usage_hour" CHECK (date_trunc('hour', "hourStart") = "hourStart"),
        CONSTRAINT "CHK_session_token_usage_names" CHECK (char_length("source") > 0 AND char_length("model") > 0)
      )
    `);
    // Q2: the tenant, then the range.
    await queryRunner.query(
      `CREATE INDEX "IDX_session_token_usage_hour" ON "session_token_usage" ("organizationId", "hourStart")`,
    );

    await queryRunner.query(`
      CREATE TABLE "session_tool_usage" (
        "organizationId" uuid NOT NULL,
        "sessionId"      uuid NOT NULL,
        "source"         varchar(128) NOT NULL,
        "hourStart"      TIMESTAMP WITH TIME ZONE NOT NULL,
        "tool"           varchar(128) NOT NULL,
        "calls"          integer NOT NULL DEFAULT 0,
        "errors"         integer,
        "createdAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_session_tool_usage" PRIMARY KEY ("organizationId", "sessionId", "source", "hourStart", "tool"),
        CONSTRAINT "FK_session_tool_usage_session"
          FOREIGN KEY ("organizationId", "sessionId") REFERENCES "work_session"("organizationId", "id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "CHK_session_tool_usage_counts" CHECK (
          "calls" >= 0 AND ("errors" IS NULL OR ("errors" >= 0 AND "errors" <= "calls"))
        ),
        CONSTRAINT "CHK_session_tool_usage_hour" CHECK (date_trunc('hour', "hourStart") = "hourStart"),
        CONSTRAINT "CHK_session_tool_usage_names" CHECK (char_length("source") > 0 AND char_length("tool") > 0)
      )
    `);
    // Q2: the tenant, then the range.
    await queryRunner.query(
      `CREATE INDEX "IDX_session_tool_usage_hour" ON "session_tool_usage" ("organizationId", "hourStart")`,
    );

    await queryRunner.query(`
      CREATE TABLE "plan_limit_sample" (
        "hostId"         uuid NOT NULL,
        "agent"          varchar(32) NOT NULL,
        "window"         varchar(16) NOT NULL,
        "observedAt"     TIMESTAMP WITH TIME ZONE NOT NULL,
        "organizationId" uuid NOT NULL,
        "usedPercent"    numeric(5,2) NOT NULL,
        "resetsAt"       TIMESTAMP WITH TIME ZONE,
        "createdAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_plan_limit_sample" PRIMARY KEY ("hostId", "agent", "window", "observedAt"),
        CONSTRAINT "FK_plan_limit_sample_host"
          FOREIGN KEY ("hostId") REFERENCES "host"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_plan_limit_sample_organization"
          FOREIGN KEY ("organizationId") REFERENCES "organization"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "CHK_plan_limit_sample_window" CHECK ("window" IN ('five_hour', 'seven_day')),
        CONSTRAINT "CHK_plan_limit_sample_percent" CHECK ("usedPercent" >= 0 AND "usedPercent" <= 100)
      )
    `);
    // Q4 and the organization's foreign key: the tenant, then the range.
    await queryRunner.query(
      `CREATE INDEX "IDX_plan_limit_sample_organization" ON "plan_limit_sample" ("organizationId", "observedAt")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_plan_limit_sample_organization"`);
    await queryRunner.query(`DROP TABLE "plan_limit_sample"`);
    await queryRunner.query(`DROP INDEX "IDX_session_tool_usage_hour"`);
    await queryRunner.query(`DROP TABLE "session_tool_usage"`);
    await queryRunner.query(`DROP INDEX "IDX_session_token_usage_hour"`);
    await queryRunner.query(`DROP TABLE "session_token_usage"`);
  }
}
