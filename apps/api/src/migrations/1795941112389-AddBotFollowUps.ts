import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A follow-up a bot promised with `check_back`, kept as a row. Until now a chain of
 * looks was only delayed jobs, each set by the bot remembering to call
 * `check_back` again, with nothing the person could read or stop.
 *
 * - One row per promise. `"target"` is what the bot looks at and
 *   `"condition"` what counts as done (null when the bot named none);
 *   `"conditionKey"` is a digest of both, folded, and
 *   `UQ_bot_follow_up_active_condition` holds one active row per key and
 *   bot: a second promise of the same condition reuses the first, a
 *   different condition on the same target is a row of its own.
 * - `"status"` is where it stands (`active`, `completed`, `cancelled`,
 *   `expired`) and `"endedAt"` when it got there; an ended row has nothing
 *   due (`"nextCheckAt"` null).
 * - `"looks"` counts the looks claimed. A due job carries the count it was
 *   staged at and does nothing once the row moved past it, so a job
 *   delivered twice is one look and a cancelled row wakes nothing. The jobs
 *   are the existing `bot-check-backs` queue on the outbox: no scheduler of
 *   its own.
 * - `"lastOutcome"` is what the newest look found; `"lastVerifiedState"` and
 *   `"lastVerifiedAt"` the newest state a look could verify, which a look
 *   that could not verify leaves as it was; `"evidence"` what the look that
 *   found it done saw.
 * - `"deadlineAt"` is at most a day after it was made, the horizon a chain
 *   of looks always had (`CHK_bot_follow_up_deadline`).
 * - `"conversationId"` is where the promise was made; no foreign key, it is
 *   the bot's id for its console chat or a channel conversation's id.
 * - `"credentialScopes"` and `"timeZone"` are the promising turn's: a look
 *   reaches no further than the message that made it.
 * - `"version"`: a look's report, a due job, a cancel and the expiry race,
 *   and each writes at the version it loaded.
 *
 * Foreign keys: the bot, `CASCADE`; the promising turn, `CASCADE`, so
 * clearing the chat clears its follow-ups, as it does a loop. That is also
 * the retention: ended rows stay as the bot's record of what it promised
 * until its chat is cleared or it is deleted, one row per promise, at most
 * a few a day.
 *
 * Access patterns:
 * - a due job, a look's report, a cancel: by id (the primary key);
 * - a promise that may repeat one: the bot's active row of a key,
 *   `UQ_bot_follow_up_active_condition`;
 * - the list the console and `list_follow_ups` read: a bot's rows, newest
 *   first, `IDX_bot_follow_up_bot`, which also backs the bot's foreign key;
 * - clearing a chat: `IDX_bot_follow_up_origin_turn` backs that key.
 */
export class AddBotFollowUps1795941112389 implements MigrationInterface {
  name = 'AddBotFollowUps1795941112389';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE bot_follow_up (
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" uuid NOT NULL,
        "botId" uuid NOT NULL,
        "originTurnId" uuid NOT NULL,
        "conversationId" uuid NOT NULL,
        target varchar(300) NOT NULL,
        condition varchar(300),
        "conditionKey" char(64) NOT NULL,
        notify varchar(16) NOT NULL,
        status varchar(16) NOT NULL DEFAULT 'active',
        looks integer NOT NULL DEFAULT 0,
        "nextCheckAt" timestamptz,
        "deadlineAt" timestamptz NOT NULL,
        "lastCheckedAt" timestamptz,
        "lastOutcome" varchar(16),
        "lastVerifiedState" varchar(300),
        "lastVerifiedAt" timestamptz,
        evidence varchar(500),
        "credentialScopes" jsonb,
        "timeZone" varchar(64),
        "endedAt" timestamptz,
        version integer NOT NULL DEFAULT 1,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_follow_up" PRIMARY KEY (id),
        CONSTRAINT "CHK_bot_follow_up_status" CHECK (status IN ('active', 'completed', 'cancelled', 'expired') AND (status = 'active') = ("endedAt" IS NULL) AND (status = 'active' OR "nextCheckAt" IS NULL)),
        CONSTRAINT "CHK_bot_follow_up_notify" CHECK (notify IN ('changes', 'outcome', 'success')),
        CONSTRAINT "CHK_bot_follow_up_outcome" CHECK ("lastOutcome" IS NULL OR "lastOutcome" IN ('unchanged', 'changed', 'done', 'unverified')),
        CONSTRAINT "CHK_bot_follow_up_target" CHECK (char_length(target) > 0),
        CONSTRAINT "CHK_bot_follow_up_condition" CHECK (condition IS NULL OR char_length(condition) > 0),
        CONSTRAINT "CHK_bot_follow_up_looks" CHECK (looks >= 0),
        CONSTRAINT "CHK_bot_follow_up_verified" CHECK (num_nonnulls("lastVerifiedState", "lastVerifiedAt") <> 1),
        CONSTRAINT "CHK_bot_follow_up_deadline" CHECK (isfinite("deadlineAt") AND "deadlineAt" - "createdAt" <= interval '24 hours 1 minute'),
        CONSTRAINT "CHK_bot_follow_up_credential_scopes" CHECK ("credentialScopes" IS NULL OR jsonb_typeof("credentialScopes") = 'array')
      )
    `);
    await queryRunner.query(
      `ALTER TABLE bot_follow_up ADD CONSTRAINT "FK_bot_follow_up_bot" FOREIGN KEY ("organizationId", "botId") REFERENCES bot("organizationId", id) ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE bot_follow_up ADD CONSTRAINT "FK_bot_follow_up_origin_turn" FOREIGN KEY ("organizationId", "originTurnId") REFERENCES bot_turn("organizationId", id) ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_bot_follow_up_active_condition" ON bot_follow_up ("organizationId", "botId", "conditionKey") WHERE status = 'active'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_follow_up_bot" ON bot_follow_up ("organizationId", "botId", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_follow_up_origin_turn" ON bot_follow_up ("organizationId", "originTurnId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE bot_follow_up`);
  }
}
