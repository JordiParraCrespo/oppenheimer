import '@oppenheimer/env/load';
import { Pool } from 'pg';

/**
 * Direct database access for the tests: reset tokens are read from Better
 * Auth's `verification` table instead of a mail catcher.
 *
 * Connection settings are the root `.env`'s `DB_*` variables, the same ones
 * `database.config.ts` and Better Auth's pool read, so the suite asserts
 * against the API's own database. Blank is read as unset, matching
 * `orUndefined` in `apps/api/src/config/env.ts`, so a commented-out
 * `DB_PASSWORD=` behaves identically on both sides.
 */
const orUndefined = (value: string | undefined): string | undefined =>
  value?.trim() ? value : undefined;

const pool = new Pool({
  host: orUndefined(process.env.DB_HOST) ?? 'localhost',
  port: Number.parseInt(orUndefined(process.env.DB_PORT) ?? '5432', 10),
  user: orUndefined(process.env.DB_USERNAME) ?? 'oppenheimer',
  password: orUndefined(process.env.DB_PASSWORD) ?? 'oppenheimer',
  database: orUndefined(process.env.DB_DATABASE) ?? 'oppenheimer',
  max: 5,
  // Test files inside one worker share this module, so no single file may own
  // the pool's lifetime — an `end()` in one file's afterAll would break every
  // other file still running in that worker. Releasing idle clients instead
  // lets the worker exit on its own.
  allowExitOnIdle: true,
});

export async function query<T extends Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const { rows } = await pool.query<T>(sql, params);
  return rows;
}

export type UserRow = {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  firstName: string | null;
  lastName: string | null;
  role: string | null;
  banned: boolean | null;
  isActive: boolean | null;
};

export async function findUserByEmail(email: string): Promise<UserRow | undefined> {
  const rows = await query<UserRow>('SELECT * FROM "user" WHERE lower("email") = lower($1)', [
    email,
  ]);
  return rows[0];
}

/**
 * The reset token as Better Auth stores it: the `verification` row's identifier
 * is `reset-password:<token>` and its value is the user id. Returns the newest
 * token for the user, expired or not: what the latest email carried.
 */
export async function findResetToken(email: string): Promise<string | undefined> {
  const rows = await query<{ identifier: string }>(
    `SELECT v."identifier"
       FROM "verification" v
       JOIN "user" u ON u."id"::text = v."value"
      WHERE lower(u."email") = lower($1)
        AND v."identifier" LIKE 'reset-password:%'
      ORDER BY v."createdAt" DESC
      LIMIT 1`,
    [email],
  );
  const identifier = rows[0]?.identifier;
  return identifier ? identifier.slice('reset-password:'.length) : undefined;
}

/** Force a token to look expired without waiting out its real lifetime. */
export async function expireResetToken(token: string): Promise<void> {
  await query(
    `UPDATE "verification" SET "expiresAt" = now() - interval '1 hour' WHERE "identifier" = $1`,
    [`reset-password:${token}`],
  );
}

export async function findSessionsForUser(userId: string): Promise<{ id: string }[]> {
  return query<{ id: string }>('SELECT "id" FROM "session" WHERE "userId" = $1', [userId]);
}

/** The RBAC roles actually attached to a user through the `user_role` join. */
export async function findRoleNames(userId: string): Promise<string[]> {
  const rows = await query<{ name: string }>(
    `SELECT r."name" FROM "user_role" ur JOIN "role" r ON r."id" = ur."roleId" WHERE ur."userId" = $1`,
    [userId],
  );
  return rows.map((row) => row.name);
}

export async function findOrganizationsForUser(
  userId: string,
): Promise<{ organizationId: string; role: string; orgName: string }[]> {
  return query<{ organizationId: string; role: string; orgName: string }>(
    `SELECT m."organizationId", m."role", o."name" AS "orgName"
       FROM "member" m JOIN "organization" o ON o."id" = m."organizationId"
      WHERE m."userId" = $1`,
    [userId],
  );
}

export async function findTeamsForUser(userId: string): Promise<{ name: string }[]> {
  return query<{ name: string }>(
    `SELECT t."name" FROM "teamMember" tm JOIN "team" t ON t."id" = tm."teamId" WHERE tm."userId" = $1`,
    [userId],
  );
}

/** Password hash, so tests can prove a reset actually changed the credential. */
export async function findPasswordHash(userId: string): Promise<string | undefined> {
  const rows = await query<{ password: string | null }>(
    `SELECT "password" FROM "account" WHERE "userId" = $1 AND "providerId" = 'credential'`,
    [userId],
  );
  return rows[0]?.password ?? undefined;
}

export async function setUserRole(userId: string, role: string): Promise<void> {
  await query('UPDATE "user" SET "role" = $1 WHERE "id" = $2', [role, userId]);
  await query(
    `INSERT INTO "user_role" ("userId", "roleId")
       SELECT $1, r."id" FROM "role" r WHERE r."name" = $2
       ON CONFLICT DO NOTHING`,
    [userId, role],
  );
  // A global assignment written behind the API's back: bump the user's role
  // version as `UserRoleRepository` would, or a cached role set keeps answering.
  await query(
    `INSERT INTO "user_role_version" ("userId", "version") VALUES ($1, 2)
     ON CONFLICT ("userId") DO UPDATE SET "version" = "user_role_version"."version" + 1`,
    [userId],
  );
}

/**
 * A bot's routine written straight into the tables:
 * a bot makes its routines through its own tool, in a turn of a real model,
 * so a spec about the Routines tab seeds one instead. A daily schedule at
 * 09:00 UTC, on. One statement, so the deferred revision key holds.
 */
export async function insertBotRoutine(
  botId: string,
  name: string,
  prompt: string,
): Promise<string> {
  const rows = await query<{ id: string }>(
    `WITH bot AS (SELECT "organizationId" FROM bot WHERE id = $1),
          owner AS (SELECT "userId" FROM member m JOIN bot ON m."organizationId" = bot."organizationId" LIMIT 1),
          ids AS (SELECT gen_random_uuid() AS automation, gen_random_uuid() AS revision),
          a AS (
            INSERT INTO automation (id, "organizationId", "projectId", "runTarget", "botId", "ownerUserId", name, "currentRevisionId")
            SELECT ids.automation, bot."organizationId", NULL, 'bot', $1, owner."userId", $2, ids.revision
              FROM bot, owner, ids
            RETURNING id
          ),
          r AS (
            INSERT INTO automation_revision (id, "organizationId", "automationId", number, permission, prompt, "createdByUserId")
            SELECT ids.revision, bot."organizationId", ids.automation, 1, 'auto', $3, owner."userId"
              FROM bot, owner, ids
          ),
          t AS (
            INSERT INTO automation_trigger ("organizationId", "automationId", position, source, "eventType", config, timezone, "nextFireAt")
            SELECT bot."organizationId", ids.automation, 0, 'schedule', 'schedule',
                   '{"frequency":"daily","hour":9,"minute":0}'::jsonb, 'UTC',
                   date_trunc('day', now()) + interval '1 day 9 hours'
              FROM bot, ids
          )
     SELECT id FROM a`,
    [botId, name, prompt],
  );
  return rows[0].id;
}

/**
 * A routine that wakes on new mail in one Gmail account, seeded as
 * `insertBotRoutine` seeds a schedule: a bot makes one through its own tool and
 * a real model. The account need not exist for the card.
 */
export async function insertBotMailRoutine(
  botId: string,
  name: string,
  connectionId: string,
  search: string | null,
): Promise<string> {
  const filter = search ? { op: 'equals', value: search } : { op: 'any' };
  const rows = await query<{ id: string }>(
    `WITH bot AS (SELECT "organizationId" FROM bot WHERE id = $1),
          owner AS (SELECT "userId" FROM member m JOIN bot ON m."organizationId" = bot."organizationId" LIMIT 1),
          ids AS (SELECT gen_random_uuid() AS automation, gen_random_uuid() AS revision, gen_random_uuid() AS trigger),
          a AS (
            INSERT INTO automation (id, "organizationId", "projectId", "runTarget", "botId", "ownerUserId", name, "currentRevisionId")
            SELECT ids.automation, bot."organizationId", NULL, 'bot', $1, owner."userId", $2, ids.revision
              FROM bot, owner, ids
            RETURNING id
          ),
          r AS (
            INSERT INTO automation_revision (id, "organizationId", "automationId", number, permission, prompt, "createdByUserId")
            SELECT ids.revision, bot."organizationId", ids.automation, 1, 'auto', 'Answer the mail.', owner."userId"
              FROM bot, owner, ids
          ),
          t AS (
            INSERT INTO automation_trigger (id, "organizationId", "automationId", position, source, "eventType", config)
            SELECT ids.trigger, bot."organizationId", ids.automation, 0, 'gmail', 'mail_received',
                   jsonb_build_object('connectionId', $3::text, 'filter', $4::jsonb)
              FROM bot, ids
          ),
          s AS (
            INSERT INTO automation_trigger_subject ("triggerId", "subjectKind", "subjectRef", "organizationId")
            SELECT ids.trigger, 'gmail_connection', $3, bot."organizationId"
              FROM bot, ids
          )
     SELECT id FROM a`,
    [botId, name, connectionId, JSON.stringify(filter)],
  );
  return rows[0].id;
}

/**
 * A routine that wakes on its webhook URL, seeded as `insertBotRoutine` seeds
 * a schedule: a bot adds the trigger through its own tool and a real model.
 * It has no URL until the Routines tab issues one.
 */
export async function insertBotWebhookRoutine(
  botId: string,
  name: string,
  prompt: string,
): Promise<string> {
  const rows = await query<{ id: string }>(
    `WITH bot AS (SELECT "organizationId" FROM bot WHERE id = $1),
          owner AS (SELECT "userId" FROM member m JOIN bot ON m."organizationId" = bot."organizationId" LIMIT 1),
          ids AS (SELECT gen_random_uuid() AS automation, gen_random_uuid() AS revision),
          a AS (
            INSERT INTO automation (id, "organizationId", "projectId", "runTarget", "botId", "ownerUserId", name, "currentRevisionId")
            SELECT ids.automation, bot."organizationId", NULL, 'bot', $1, owner."userId", $2, ids.revision
              FROM bot, owner, ids
            RETURNING id
          ),
          r AS (
            INSERT INTO automation_revision (id, "organizationId", "automationId", number, permission, prompt, "createdByUserId")
            SELECT ids.revision, bot."organizationId", ids.automation, 1, 'auto', $3, owner."userId"
              FROM bot, owner, ids
          ),
          t AS (
            INSERT INTO automation_trigger ("organizationId", "automationId", position, source, "eventType", config)
            SELECT bot."organizationId", ids.automation, 0, 'webhook', 'webhook_received', '{}'::jsonb
              FROM bot, ids
          )
     SELECT id FROM a`,
    [botId, name, prompt],
  );
  return rows[0].id;
}

/** A routine run as the webhook stored it, and the bot turn it became once dispatched. */
export async function webhookRun(
  runId: string,
): Promise<{ webhookPayload: Record<string, unknown> | null; botTurnId: string | null } | null> {
  const rows = await query<{
    webhookPayload: Record<string, unknown> | null;
    botTurnId: string | null;
  }>('SELECT "webhookPayload", "botTurnId" FROM automation_run WHERE id = $1', [runId]);
  return rows[0] ?? null;
}

export async function routinePausedAt(routineId: string): Promise<Date | null> {
  const rows = await query<{ pausedAt: Date | null }>(
    'SELECT "pausedAt" FROM automation WHERE id = $1',
    [routineId],
  );
  return rows[0]?.pausedAt ?? null;
}

/**
 * A bot's pending approval written straight into the tables: a bot raises one
 * in a turn of a real model, so a spec about the Inbox seeds the turn it
 * stopped and the card it asks, with the call's stored input when the card
 * draws from it (a send card's message). One statement.
 */
export async function insertPendingBotApproval(
  botId: string,
  tool: string,
  summary: string,
  input: Record<string, unknown> = {},
): Promise<string> {
  const rows = await query<{ id: string }>(
    `WITH bot AS (SELECT "organizationId" FROM bot WHERE id = $1),
          console AS (
            INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
            SELECT $1, bot."organizationId", $1, 'console' FROM bot
            ON CONFLICT (id) DO NOTHING
          ),
          turn AS (
            INSERT INTO bot_turn ("organizationId", "botId", "conversationId", status, provider, model)
            SELECT bot."organizationId", $1, $1, 'completed', 'glm', 'glm-5'
              FROM bot
            RETURNING id, "organizationId"
          )
     INSERT INTO bot_approval ("organizationId", "botId", "turnId", tool, summary, input)
     SELECT turn."organizationId", $1, turn.id, $2, $3, $4::jsonb FROM turn
     RETURNING id`,
    [botId, tool, summary, JSON.stringify(input)],
  );
  return rows[0].id;
}

/**
 * A bot's turn that made tool calls, written straight into the tables: a
 * finished turn and its activity line holding `steps`, then what the bot `says`
 * of them, if anything, so a spec about what the chat draws for a call (a saved
 * draft's card, a session's line) needs no model. One statement.
 */
export async function insertBotActivity(
  botId: string,
  steps: Record<string, unknown>[],
  says: string | null = null,
): Promise<void> {
  await query(
    `WITH bot AS (SELECT "organizationId" FROM bot WHERE id = $1),
          console AS (
            INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
            SELECT $1, bot."organizationId", $1, 'console' FROM bot
            ON CONFLICT (id) DO NOTHING
          ),
          turn AS (
            INSERT INTO bot_turn ("organizationId", "botId", "conversationId", status, provider, model)
            SELECT bot."organizationId", $1, $1, 'completed', 'glm', 'glm-5'
              FROM bot
            RETURNING id, "organizationId"
          )
     INSERT INTO bot_message ("organizationId", "botId", "conversationId", "turnId", role, content, steps, position)
     SELECT turn."organizationId", $1, $1, turn.id, line.role, line.content, line.steps, line.position
       FROM turn,
            LATERAL (VALUES ('activity', '', $2::jsonb, 0), ('assistant', $3, '[]'::jsonb, 1))
              AS line (role, content, steps, position)
      WHERE line.content IS NOT NULL`,
    [botId, JSON.stringify(steps), says],
  );
}

/**
 * A goal waiting out a system's rate limit,
 * written straight into `bot_goal` on a finished turn of the bot: the stack
 * runs no model to set one and no Gmail to limit it, and what holds the
 * goal is the API's integration spec.
 */
export async function insertWaitingBotGoal(
  botId: string,
  objective: string,
  waiting: { system: string; until: string },
): Promise<void> {
  await query(
    `WITH bot AS (SELECT "organizationId" FROM bot WHERE id = $1),
          console AS (
            INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
            SELECT $1, bot."organizationId", $1, 'console' FROM bot
            ON CONFLICT (id) DO NOTHING
          ),
          turn AS (
            INSERT INTO bot_turn ("organizationId", "botId", "conversationId", status, provider, model)
            SELECT bot."organizationId", $1, $1, 'completed', 'glm', 'glm-5'
              FROM bot
            RETURNING id, "organizationId"
          )
     INSERT INTO bot_goal ("organizationId", "botId", "originTurnId", objective, "limit",
                           continuations, "waitingFor", "waitingUntil")
     SELECT turn."organizationId", $1, turn.id, $2, 5, 2, $3, $4 FROM turn`,
    [botId, objective, waiting.system, waiting.until],
  );
}

/**
 * A send a bot scheduled from its owner's Gmail,
 * written straight into `mail_send` in the bot's workspace: the stack has no
 * Gmail to approve one against, and the list and its Cancel are the API's.
 */
export async function insertScheduledMail(
  botId: string,
  userId: string,
  subject: string,
  scheduledFor: Date,
): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO mail_send ("organizationId", "userId", "botId", "approvalId", kind, "accountEmail",
                            recipients, subject, status, "scheduledFor", plan)
     SELECT bot."organizationId", $2, $1, gen_random_uuid(), 'new', 'ana@acme.test',
            ARRAY['Bo Ruiz <bo@client.test>'], $3, 'scheduled', $4, '{}'::jsonb
       FROM bot WHERE bot.id = $1
     RETURNING id`,
    [botId, userId, subject, scheduledFor],
  );
  return rows[0].id;
}

/**
 * One of a person's Gmail accounts, written straight into `gmail_connection`
 * with how the minute's poll last read it (`gmail_watch_check`): the stack
 * runs no Google. The token is a placeholder nothing opens, so an `active`
 * account a routine watches is read by the stack's own poll within a minute,
 * which records it failing; `revoked` is one the poll leaves alone.
 */
export async function insertWatchedGmailAccount(
  botId: string,
  userId: string,
  label: string,
  status: 'active' | 'revoked',
  check: { checkedAt: Date | null; failedAt?: Date; failure?: string; historyResetAt?: Date },
): Promise<string> {
  const rows = await query<{ id: string }>(
    `WITH c AS (
       INSERT INTO gmail_connection ("organizationId", "userId", "googleSubject", "accountEmail", label,
                                     "refreshTokenSealed", status)
       SELECT bot."organizationId", $2, gen_random_uuid()::text, 'ana@acme.test', $3, '\\x00'::bytea, $8
         FROM bot WHERE bot.id = $1
       RETURNING id, "organizationId"
     ), w AS (
       INSERT INTO gmail_watch_check ("connectionId", "organizationId", "checkedAt", "failedAt", failure, "historyResetAt")
       SELECT c.id, c."organizationId", $4, $5, $6, $7 FROM c
     )
     SELECT id FROM c`,
    [
      botId,
      userId,
      label,
      check.checkedAt,
      check.failedAt ?? null,
      check.failure ?? null,
      check.historyResetAt ?? null,
      status,
    ],
  );
  return rows[0].id;
}

/**
 * One run of a bot routine, written straight into `automation_run`: skipped
 * with `skipReason`, or dispatched to a finished turn of the bot whose
 * messages are `messages` (an assistant line, an activity line's calls). A
 * turn of a real model is what makes these; the card only reads them.
 */
export async function insertRoutineRun(
  routineId: string,
  run:
    | { skipReason: string; at: Date }
    | {
        at: Date;
        messages: { role: 'assistant' | 'activity'; content?: string; steps?: unknown[] }[];
      },
): Promise<string> {
  const [routine] = await query<{ organizationId: string; botId: string; revisionId: string }>(
    `SELECT "organizationId", "botId", "currentRevisionId" AS "revisionId" FROM automation WHERE id = $1`,
    [routineId],
  );
  let turnId: string | null = null;
  if (!('skipReason' in run)) {
    await query(
      `INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
       VALUES ($2, $1, $2, 'console') ON CONFLICT (id) DO NOTHING`,
      [routine.organizationId, routine.botId],
    );
    const [turn] = await query<{ id: string }>(
      `INSERT INTO bot_turn ("organizationId", "botId", "conversationId", status, origin, provider, model, "createdAt")
       VALUES ($1, $2, $2, 'completed', 'routine', 'glm', 'glm-5', $3) RETURNING id`,
      [routine.organizationId, routine.botId, run.at],
    );
    turnId = turn.id;
    for (const [position, message] of run.messages.entries()) {
      await query(
        `INSERT INTO bot_message ("organizationId", "botId", "conversationId", "turnId", role, content, steps, position)
         VALUES ($1, $2, $2, $3, $4, $5, $6::jsonb, $7)`,
        [
          routine.organizationId,
          routine.botId,
          turnId,
          message.role,
          message.content ?? '',
          JSON.stringify(message.steps ?? []),
          position,
        ],
      );
    }
  }
  const [inserted] = await query<{ id: string }>(
    `INSERT INTO automation_run ("organizationId", "automationId", "revisionId", cause, "causeKey",
                                 "causeSummary", outcome, "skipReason", "botTurnId", "dispatchedAt", "createdAt")
     VALUES ($1, $2, $3, 'manual', gen_random_uuid()::text, '{"label":"Run now","text":"","eventType":"manual"}'::jsonb,
             $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      routine.organizationId,
      routineId,
      routine.revisionId,
      'skipReason' in run ? 'skipped' : 'dispatched',
      'skipReason' in run ? run.skipReason : null,
      turnId,
      'skipReason' in run ? null : run.at,
      run.at,
    ],
  );
  return inserted.id;
}

/**
 * `count` sessions in two projects of the workspace, each with attended time
 * today in one hour (session i attended `5 × (count - i)` seconds, so the busiest is the
 * first), as cloud sessions so they need no host, written straight to the tables Analytics reads: what a runner's
 * attention reports leave behind, without a runner. Returns the project ids,
 * the one holding even sessions first.
 */
export async function insertAttendedSessions(
  organizationId: string,
  userId: string,
  count: number,
): Promise<{ projectIds: [string, string] }> {
  const projects = await query<{ id: string }>(
    `INSERT INTO "project" ("organizationId", "name", "slug")
     SELECT $1, 'Analytics ' || n, 'analytics-' || n || '-' || substr(md5(random()::text), 1, 8)
       FROM generate_series(1, 2) AS n
     RETURNING "id"`,
    [organizationId],
  );
  const [even, odd] = projects.map((row) => row.id) as [string, string];
  await query(
    `WITH made AS (
       INSERT INTO "work_session" ("organizationId", "projectId", "createdByUserId", "name", "slug", "agent", "place")
       SELECT $1, CASE WHEN n % 2 = 0 THEN $3::uuid ELSE $4::uuid END, $2,
              'Session ' || lpad(n::text, 4, '0'), 'session-' || n || '-' || substr(md5(random()::text), 1, 8),
              'claude-code', 'cloud'
         FROM generate_series(0, $5::int - 1) AS n
       RETURNING "id", "name"
     )
     INSERT INTO "session_attention"
       ("spanId", "hourStart", "organizationId", "userId", "sessionId", "openSeconds", "attendedSeconds")
     -- The hour before this one, but never yesterday: the spec reads today.
     SELECT gen_random_uuid(), GREATEST(date_trunc('hour', now()) - interval '1 hour', date_trunc('day', now())),
            $1, $2, made."id",
            ($5::int - substr(made."name", 9)::int) * 5, ($5::int - substr(made."name", 9)::int) * 5
       FROM made`,
    [organizationId, userId, even, odd, count],
  );
  return { projectIds: [even, odd] };
}

/**
 * `count` tools called today by one cloud session's agent in a new project of
 * the workspace, written straight to the meter Analytics reads: what a
 * runner's usage reports leave behind, without a runner. Tool i is
 * `e2e_tool_<i>` with `2 × (count - i)` calls, so the busiest is the first;
 * from the fifth call on, one failed in every five.
 */
export async function insertToolCalls(
  organizationId: string,
  userId: string,
  count: number,
): Promise<void> {
  await query(
    `WITH project AS (
       INSERT INTO "project" ("organizationId", "name", "slug")
       VALUES ($1, 'Tools', 'tools-' || substr(md5(random()::text), 1, 8))
       RETURNING "id"
     ), made AS (
       INSERT INTO "work_session" ("organizationId", "projectId", "createdByUserId", "name", "slug", "agent", "place")
       SELECT $1, project."id", $2, 'Tool calls', 'tool-calls-' || substr(md5(random()::text), 1, 8),
              'claude-code', 'cloud'
         FROM project
       RETURNING "id"
     )
     INSERT INTO "session_tool_usage" ("organizationId", "sessionId", "source", "hourStart", "tool", "calls", "errors")
     SELECT $1, made."id", 'main', date_trunc('hour', now()), 'e2e_tool_' || lpad(n::text, 2, '0'),
            ($3::int - n) * 2, (($3::int - n) * 2) / 5
       FROM made, generate_series(0, $3::int - 1) AS n`,
    [organizationId, userId, count],
  );
}

/**
 * `closed` closed sessions (resolved) named `Closed 0000`, `Closed 0001`, …,
 * then one session for each of `named`, also closed, and `open` live ones
 * named `Open 0000`, … in a new project of the workspace, as cloud sessions
 * so they need no host. A close needs a host to answer it; these are what
 * closes leave behind, written straight to the table. Returns the project id.
 */
export async function insertClosedSessions(
  organizationId: string,
  userId: string,
  { closed, named = [], open = 0 }: { closed: number; named?: string[]; open?: number },
): Promise<string> {
  const [project] = await query<{ id: string }>(
    `INSERT INTO "project" ("organizationId", "name", "slug")
     VALUES ($1, 'Closed sessions', 'closed-' || substr(md5(random()::text), 1, 8))
     RETURNING "id"`,
    [organizationId],
  );
  const rows = [
    ...Array.from({ length: closed }, (_, n) => ({
      name: `Closed ${String(n).padStart(4, '0')}`,
      state: 'resolved',
    })),
    ...named.map((name) => ({ name, state: 'resolved' })),
    ...Array.from({ length: open }, (_, n) => ({
      name: `Open ${String(n).padStart(4, '0')}`,
      state: 'open',
    })),
  ];
  await query(
    `INSERT INTO "work_session"
       ("organizationId", "projectId", "createdByUserId", "name", "slug", "agent", "place", "state")
     SELECT $1, $2, $3, seed.name, 'closed-session-' || substr(md5(random()::text || seed.n), 1, 6),
            'claude-code', 'cloud', seed.state
       FROM unnest($4::text[], $5::text[]) WITH ORDINALITY AS seed(name, state, n)`,
    [
      organizationId,
      project?.id,
      userId,
      rows.map((row) => row.name),
      rows.map((row) => row.state),
    ],
  );
  return project?.id ?? '';
}

/** One open pull request as the queue stores it; the rest of the row is a quick, passing change. */
export interface StoredPullSeed {
  number: number;
  title: string;
  authorLogin?: string;
  headRef?: string;
  lane?: 'quick' | 'medium' | 'deep';
  /** How long ago it was opened, in hours: the queue's order within a lane. */
  hoursOpen?: number;
}

/**
 * A repository a person watches through their own tokens, already read from
 * GitHub whole, with its open pull requests stored: what the webhooks and the
 * reconciling read leave behind, written straight into the tables, so a spec
 * about paging and searching the queue needs no GitHub. The workspace is the
 * one the person's latest session has active, else their first. One statement.
 */
export async function seedStoredPullRequests(
  userId: string,
  githubRepoId: number,
  repository: string,
  pulls: StoredPullSeed[],
): Promise<void> {
  await query(
    `WITH workspace AS (
            SELECT COALESCE(
              (SELECT "activeOrganizationId" FROM "session"
                WHERE "userId" = $1 AND "activeOrganizationId" IS NOT NULL
                ORDER BY "createdAt" DESC LIMIT 1),
              (SELECT "organizationId" FROM "member" WHERE "userId" = $1 ORDER BY "createdAt" LIMIT 1)
            ) AS "organizationId"
          ),
          watch AS (
            INSERT INTO watched_repository ("organizationId", "userId", "installationId", "githubRepoId")
            SELECT "organizationId", $1, NULL, $2 FROM workspace
            ON CONFLICT DO NOTHING
          ),
          sync AS (
            INSERT INTO pull_request_repository_sync ("organizationId", "githubRepoId", "syncedAt", "dueAt")
            SELECT "organizationId", $2, now(), now() + interval '1 day' FROM workspace
            ON CONFLICT ("organizationId", "githubRepoId")
              DO UPDATE SET "syncedAt" = EXCLUDED."syncedAt", "dueAt" = EXCLUDED."dueAt"
          )
     INSERT INTO pull_request (
       "organizationId", "installationId", "githubRepoId", repository, number, title,
       "authorLogin", "headRef", "headSha", lane, "laneReason", additions, deletions,
       checks, mergeable, "htmlUrl", "openedAt", "githubUpdatedAt"
     )
     SELECT workspace."organizationId", NULL, $2, $3::text, seed.number, seed.title,
            seed."authorLogin", seed."headRef", 'e2e', seed.lane,
            '{"code":"small_change","lines":3,"files":1}'::jsonb, 2, 1, 'passing', true,
            'https://github.com/' || $3::text || '/pull/' || seed.number,
            now() - make_interval(hours => seed."hoursOpen"), now()
       FROM workspace,
            jsonb_to_recordset($4::jsonb) AS seed(
              number int, title text, "authorLogin" text, "headRef" text, lane text, "hoursOpen" int
            )`,
    [
      userId,
      githubRepoId,
      repository,
      JSON.stringify(
        pulls.map((pull) => ({
          number: pull.number,
          title: pull.title,
          authorLogin: pull.authorLogin ?? 'someone',
          headRef: pull.headRef ?? `change-${pull.number}`,
          lane: pull.lane ?? 'quick',
          hoursOpen: pull.hoursOpen ?? 1,
        })),
      ),
    ],
  );
}

/**
 * A finished conversation with a bot, written straight into the tables: a
 * turn for each question and its answer, a minute apart and the last one now,
 * so a spec about moving through a long chat needs no model.
 */
export async function insertBotTalk(
  botId: string,
  talk: readonly { ask: string; answer: string }[],
): Promise<void> {
  await query(
    `WITH bot AS (SELECT "organizationId" FROM bot WHERE id = $1),
          console AS (
            INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
            SELECT $1, bot."organizationId", $1, 'console' FROM bot
            ON CONFLICT (id) DO NOTHING
          ),
          said AS (
            SELECT gen_random_uuid() AS turn, line->>'ask' AS ask, line->>'answer' AS answer,
                   now() - (jsonb_array_length($2::jsonb) - at) * interval '1 minute' AS at
              FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS lines (line, at)
          ),
          turn AS (
            INSERT INTO bot_turn (id, "organizationId", "botId", "conversationId", status, provider, model, "createdAt")
            SELECT said.turn, bot."organizationId", $1, $1, 'completed', 'glm', 'glm-5', said.at
              FROM said, bot
            RETURNING id
          )
     INSERT INTO bot_message ("organizationId", "botId", "conversationId", "turnId", role, content, position, "createdAt")
     SELECT bot."organizationId", $1, $1, said.turn, line.role, line.content, line.position,
            said.at + line.position * interval '1 second'
       FROM said JOIN turn ON turn.id = said.turn, bot,
            LATERAL (VALUES ('user', said.ask, 0), ('assistant', said.answer, 1)) AS line (role, content, position)`,
    [botId, JSON.stringify(talk)],
  );
}

/** What a runner reports once it has built the worktree and started tmux. */
export async function markOpen(sessionId: string): Promise<void> {
  await query(`UPDATE "work_session" SET "state" = 'open' WHERE "id" = $1`, [sessionId]);
}
