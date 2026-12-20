import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Issue #1352 names every bot tool by its area (`sessions_start`, `mail_send`)
 * and merges the ones that did one thing two ways. What is stored under an
 * old name moves to the new one, so it keeps working, and no call that asked
 * before runs unasked after:
 *
 * - `bot_tool_permission`: the owner's setting for each tool, and each
 *   standing grant, under the name the permission is kept under now
 *   (`PERMISSION_RENAMED`): `sessions_start` keeps one per place
 *   (`sessions_start:host` from `start_session`, `sessions_start:cloud` from
 *   the two cloud starts), so a setting for one place never reaches the
 *   other. Where several old tools are one now, their settings for the same
 *   bot and subject become one: Off if any was Off, else Ask if any was Ask,
 *   else Allow only if every one of them was Allow. An old tool with no
 *   setting followed the preset, which may have asked, so an Allow some of
 *   them lacked is dropped and the new tool follows the preset.
 * - `bot_tool_usage`: the ledger's calls per bot, hour and tool; the rows of
 *   two old tools in one hour are summed into the new tool's.
 * - `bot_decision`: the ledger's cards, by the tool that asked.
 * - `bot_approval`: a card under a tool whose input carries over (as it
 *   was, or with the one field that says which old tool it was, `where`).
 *   A card whose input changed shape (`read_session_transcript`'s `from`,
 *   the plan watches' ids) keeps its old name and input, and runs as its new
 *   tool through `currentToolCall` (`bot-tool-names.policy.ts`), as a card
 *   raised by an API still running the old names during a deploy does.
 *
 * The maps are written out here, not imported, so this migration means the
 * same whatever the policies become. `down` puts each name back where only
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

/** Each old name, and the name its tool's permission is kept under now. */
const PERMISSION_RENAMED: readonly (readonly [string, string])[] = RENAMED.map(([from, to]) => {
  if (from === 'start_session') return [from, 'sessions_start:host'] as const;
  if (from.startsWith('start_cloud_session')) return [from, 'sessions_start:cloud'] as const;
  return [from, to] as const;
});

/** The cards whose input the new tool takes, with what it adds to say which old tool it was. */
const APPROVALS_CARRIED: readonly (readonly [string, string, Record<string, string>])[] = [
  ['start_session', 'sessions_start', { where: 'host' }],
  ['start_cloud_session', 'sessions_start', { where: 'cloud' }],
  ['start_cloud_sessions', 'sessions_start', { where: 'cloud' }],
  ['send_mail', 'mail_send', {}],
  ['send_draft', 'mail_send', {}],
];

/** The pairs whose new name only one old name maps to: the ones `down` can put back. */
function reversible(pairs: readonly (readonly [string, string])[]): [string, string][] {
  const counts = new Map<string, number>();
  for (const [, to] of pairs) counts.set(to, (counts.get(to) ?? 0) + 1);
  return pairs.filter(([, to]) => counts.get(to) === 1).map(([from, to]) => [to, from]);
}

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
    const permissions = valuesOf(PERMISSION_RENAMED);
    // Per bot, new name and subject, the settings of its old tools (and any
    // already under the new name) become one, then the one kept is renamed.
    await queryRunner.query(
      `WITH map("old", "new") AS (VALUES ${permissions.sql}),
       candidate AS (
         SELECT p."id", p."botId", p."tool", p."subjectKind", p."subjectKey", p."decision",
                p."updatedAt", COALESCE(m."new", p."tool") AS "target", m."old" IS NOT NULL AS "isOld"
         FROM "bot_tool_permission" p
         LEFT JOIN map m ON m."old" = p."tool"
         WHERE m."old" IS NOT NULL OR p."tool" IN (SELECT "new" FROM map)
       ),
       verdict AS (
         SELECT c."botId", c."target", c."subjectKind", c."subjectKey",
                CASE
                  WHEN bool_or(c."decision" = 'off') THEN 'off'
                  WHEN bool_or(c."decision" = 'ask') THEN 'ask'
                  WHEN count(DISTINCT c."tool") FILTER (WHERE c."isOld" AND c."decision" = 'allow')
                       = (SELECT count(*) FROM map m WHERE m."new" = c."target") THEN 'allow'
                END AS "decision"
         FROM candidate c
         GROUP BY c."botId", c."target", c."subjectKind", c."subjectKey"
         HAVING bool_or(c."isOld")
       ),
       placed AS (
         SELECT c."id", c."decision" = v."decision" AS "matches",
                row_number() OVER (
                  PARTITION BY c."botId", c."target", c."subjectKind", c."subjectKey",
                               c."decision" = v."decision"
                  ORDER BY c."updatedAt" DESC
                ) AS "rank"
         FROM candidate c
         JOIN verdict v ON v."botId" = c."botId" AND v."target" = c."target"
           AND v."subjectKind" IS NOT DISTINCT FROM c."subjectKind"
           AND v."subjectKey" IS NOT DISTINCT FROM c."subjectKey"
       )
       DELETE FROM "bot_tool_permission"
       WHERE "id" IN (SELECT "id" FROM placed WHERE "matches" IS NOT TRUE OR "rank" > 1)`,
      permissions.params,
    );
    await queryRunner.query(
      `WITH map("old", "new") AS (VALUES ${permissions.sql})
       UPDATE "bot_tool_permission" p SET "tool" = m."new" FROM map m WHERE p."tool" = m."old"`,
      permissions.params,
    );
    const map = valuesOf(RENAMED);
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
    const tables: readonly (readonly [string, readonly (readonly [string, string])[]])[] = [
      ['bot_tool_permission', PERMISSION_RENAMED],
      ['bot_decision', RENAMED],
      ['bot_approval', RENAMED],
      ['bot_tool_usage', RENAMED],
    ];
    for (const [table, pairs] of tables) {
      const back = reversible(pairs);
      if (back.length === 0) continue;
      const map = valuesOf(back);
      await queryRunner.query(
        `WITH map("new", "old") AS (VALUES ${map.sql})
         UPDATE "${table}" t SET "tool" = m."old" FROM map m WHERE t."tool" = m."new"`,
        map.params,
      );
    }
  }
}
