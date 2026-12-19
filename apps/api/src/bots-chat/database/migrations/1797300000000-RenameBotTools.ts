import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Issue #1352 names every bot tool by its area (`sessions_start`, `mail_send`)
 * and merges the ones that did one thing two ways. What is stored under an
 * old name moves to the new one, so it keeps working:
 *
 * - `bot_tool_permission`: the owner's setting for each tool, and each
 *   standing grant. Two old tools that are one tool now (`start_session` and
 *   `start_cloud_session`) can both hold a setting for the same bot and
 *   subject; the strictest stays (Off, then Ask, then Allow), so merging
 *   never opens what the owner had closed.
 * - `bot_tool_usage`: the ledger's calls per bot, hour and tool; the rows of
 *   two old tools in one hour are summed into the new tool's.
 * - `bot_decision`: the ledger's cards, by the tool that asked.
 * - `bot_approval`: a card under a tool whose input carries over (as it
 *   was, or with the one field that says which old tool it was, `where`).
 *   A card whose input changed shape (`start_cloud_sessions`' batch,
 *   `read_session_transcript`'s `from`, the plan watches' ids) keeps its old
 *   name and input, and runs as its new tool through `currentToolCalls`
 *   (`bot-tool-names.policy.ts`), as a card raised by an API still running
 *   the old names during a deploy does.
 *
 * The map is written out here, not imported, so this migration means the
 * same whatever the policy becomes. `down` puts each name back where only
 * one old name maps to a new one; a merged tool's rows stay under the new
 * name, which the old API no longer offers, so its settings fall back to the
 * preset.
 */
const RENAMED: readonly (readonly [string, string])[] = [
  ['start_session', 'sessions_start'],
  ['start_cloud_session', 'sessions_start'],
  ['start_cloud_sessions', 'sessions_start'],
  ['list_sessions', 'sessions_list'],
  ['search_sessions', 'sessions_list'],
  ['read_session', 'sessions_read'],
  ['read_session_transcript', 'sessions_read'],
  ['send_mail', 'mail_send'],
  ['send_draft', 'mail_send'],
  ['watch_project', 'plan_watch'],
  ['watch_milestone', 'plan_watch'],
  ['unwatch_project', 'plan_unwatch'],
  ['unwatch_milestone', 'plan_unwatch'],
];

/** The cards whose input the new tool takes, with what it adds to say which old tool it was. */
const APPROVALS_CARRIED: readonly (readonly [string, string, Record<string, string>])[] = [
  ['start_session', 'sessions_start', { where: 'host' }],
  ['start_cloud_session', 'sessions_start', { where: 'cloud' }],
  ['send_mail', 'mail_send', {}],
  ['send_draft', 'mail_send', {}],
];

/** `VALUES ($1, $2), ($3, $4), …` and its parameters, for a list of pairs. */
function valuesOf(pairs: readonly (readonly [string, string])[]): {
  sql: string;
  params: string[];
} {
  return {
    sql: pairs.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2})`).join(', '),
    params: pairs.flat(),
  };
}

export class RenameBotTools1797300000000 implements MigrationInterface {
  name = 'RenameBotTools1797300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const map = valuesOf(RENAMED);
    // The strictest setting per bot, new tool and subject survives; the rest go.
    await queryRunner.query(
      `WITH map("old", "new") AS (VALUES ${map.sql}),
       candidate AS (
         SELECT p."id", p."botId", p."subjectKind", p."subjectKey", p."decision", p."updatedAt",
                COALESCE(m."new", p."tool") AS "target"
         FROM "bot_tool_permission" p
         LEFT JOIN map m ON m."old" = p."tool"
         WHERE m."old" IS NOT NULL OR p."tool" IN (SELECT "new" FROM map)
       ),
       ranked AS (
         SELECT "id", row_number() OVER (
           PARTITION BY "botId", "target", "subjectKind", "subjectKey"
           ORDER BY CASE "decision" WHEN 'off' THEN 0 WHEN 'ask' THEN 1 ELSE 2 END, "updatedAt" DESC
         ) AS "rank"
         FROM candidate
       )
       DELETE FROM "bot_tool_permission" WHERE "id" IN (SELECT "id" FROM ranked WHERE "rank" > 1)`,
      map.params,
    );
    await queryRunner.query(
      `WITH map("old", "new") AS (VALUES ${map.sql})
       UPDATE "bot_tool_permission" p SET "tool" = m."new" FROM map m WHERE p."tool" = m."old"`,
      map.params,
    );
    // The ledger's calls: an old tool's hour added into its new tool's.
    await queryRunner.query(
      `WITH map("old", "new") AS (VALUES ${map.sql})
       INSERT INTO "bot_tool_usage"
         ("organizationId", "botId", "hourStart", "tool", "calls", "errors", "createdAt", "updatedAt")
       SELECT u."organizationId", u."botId", u."hourStart", m."new",
              sum(u."calls")::int, sum(u."errors")::int, min(u."createdAt"), max(u."updatedAt")
       FROM "bot_tool_usage" u JOIN map m ON m."old" = u."tool"
       GROUP BY u."organizationId", u."botId", u."hourStart", m."new"
       ON CONFLICT ("organizationId", "botId", "hourStart", "tool") DO UPDATE SET
         "calls" = "bot_tool_usage"."calls" + EXCLUDED."calls",
         "errors" = "bot_tool_usage"."errors" + EXCLUDED."errors",
         "updatedAt" = GREATEST("bot_tool_usage"."updatedAt", EXCLUDED."updatedAt")`,
      map.params,
    );
    await queryRunner.query(
      `WITH map("old", "new") AS (VALUES ${map.sql})
       DELETE FROM "bot_tool_usage" u USING map m WHERE u."tool" = m."old"`,
      map.params,
    );
    await queryRunner.query(
      `WITH map("old", "new") AS (VALUES ${map.sql})
       UPDATE "bot_decision" d SET "tool" = m."new" FROM map m WHERE d."tool" = m."old"`,
      map.params,
    );
    for (const [from, to, adds] of APPROVALS_CARRIED) {
      await queryRunner.query(
        `UPDATE "bot_approval" SET "tool" = $2, "input" = "input" || $3::jsonb WHERE "tool" = $1`,
        [from, to, JSON.stringify(adds)],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const counts = new Map<string, number>();
    for (const [, to] of RENAMED) counts.set(to, (counts.get(to) ?? 0) + 1);
    const back = RENAMED.filter(([, to]) => counts.get(to) === 1).map(
      ([from, to]) => [to, from] as const,
    );
    if (back.length === 0) return;
    const map = valuesOf(back);
    for (const table of ['bot_tool_permission', 'bot_decision', 'bot_approval', 'bot_tool_usage']) {
      await queryRunner.query(
        `WITH map("new", "old") AS (VALUES ${map.sql})
         UPDATE "${table}" t SET "tool" = m."old" FROM map m WHERE t."tool" = m."new"`,
        map.params,
      );
    }
  }
}
