import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Skills written elsewhere and installed into a bot: where each came from,
 * and the files it brought with it. The skill itself stays a `bot_skill`
 * row like any other; these tables hang off it.
 *
 * - `bot_skill_origin` is its own table, not columns on `bot_skill`: most
 *   skills have none, it has its own writer (an install or an update, never
 *   the skill form or the bot's `patch_skill`), and the prompt's read of
 *   `bot_skill` each turn stays narrow. Its kind-specific columns are pinned
 *   by `CHK_bot_skill_origin_source`; the mapper turns them into one typed
 *   locator per kind and is the only reader of them.
 * - `bot_skill_file` holds the bundled files as text (at most 50 files and
 *   1 MB a skill, counted by the command before the write), read with the
 *   skill and written in the same transaction; object storage would be a
 *   second write that can fail alone. A file is never edited in place: an
 *   update replaces the set, so there is no `updatedAt`.
 * - Both reference the skill on `("organizationId", "id")`, as `bot_skill`
 *   references `bot`, so neither can point into another workspace; the new
 *   `UQ_bot_skill_organization_id` is that key's target, and the tenant leads
 *   both primary keys, which are the foreign keys' indexes.
 * - `findings` is `jsonb`: shown, never queried, at most 100 rows, every
 *   excerpt masked and cut by the scan before it is stored.
 * - `installedById` and `acceptedById` are Better Auth user ids with no
 *   foreign key: the account's deletion removes its workspace and these with
 *   it.
 *
 * Access patterns and the index that serves each:
 *   Q1 a bot's skills with their origins (Settings) → PK_bot_skill_origin, joined per skill
 *   Q2 one skill's origin                           → PK_bot_skill_origin
 *   Q3 one skill's files, by path                   → PK_bot_skill_file (prefix)
 *   Q5 a skill deleted                              → cascades from bot_skill
 *
 * Bounded: one origin and at most 50 files per skill, at most 50 skills a bot.
 */
export class AddInstalledSkills1797726760633 implements MigrationInterface {
  name = 'AddInstalledSkills1797726760633';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bot_skill" ADD CONSTRAINT "UQ_bot_skill_organization_id" UNIQUE ("organizationId", "id")`,
    );
    await queryRunner.query(`
      CREATE TABLE "bot_skill_origin" (
        "skillId"        uuid NOT NULL,
        "organizationId" uuid NOT NULL,
        "kind"           character varying(8) NOT NULL,
        "foundVia"       character varying(16),
        "sourceUrl"      character varying(2048),
        "repository"     character varying(200),
        "path"           character varying(1024),
        "ref"            character varying(255),
        "package"        character varying(200),
        "version"        character varying(64),
        "revision"       character varying(80) NOT NULL,
        "contentHash"    character varying(80) NOT NULL,
        "fileName"       character varying(255),
        "trust"          character varying(12) NOT NULL,
        "verdict"        character varying(12) NOT NULL,
        "findings"       jsonb NOT NULL DEFAULT '[]',
        "acceptedById"   text,
        "installedById"  text NOT NULL,
        "createdAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "checkedAt"      TIMESTAMP WITH TIME ZONE,
        "latestRevision" character varying(80),
        CONSTRAINT "PK_bot_skill_origin" PRIMARY KEY ("organizationId", "skillId"),
        CONSTRAINT "FK_bot_skill_origin_skill" FOREIGN KEY ("organizationId", "skillId")
          REFERENCES "bot_skill"("organizationId", "id") ON DELETE CASCADE,
        CONSTRAINT "CHK_bot_skill_origin_kind" CHECK ("kind" IN ('github', 'clawhub', 'upload')),
        CONSTRAINT "CHK_bot_skill_origin_found_via"
          CHECK ("foundVia" IS NULL OR ("kind" = 'github' AND "foundVia" = 'skills.sh')),
        CONSTRAINT "CHK_bot_skill_origin_trust" CHECK ("trust" IN ('trusted', 'community')),
        CONSTRAINT "CHK_bot_skill_origin_verdict" CHECK ("verdict" IN ('safe', 'caution', 'dangerous')),
        CONSTRAINT "CHK_bot_skill_origin_source" CHECK (
          ("kind" = 'github'
            AND num_nulls("sourceUrl", "repository", "path") = 0
            AND num_nonnulls("package", "version", "fileName") = 0)
          OR ("kind" = 'clawhub'
            AND num_nulls("sourceUrl", "package", "version") = 0
            AND num_nonnulls("repository", "path", "ref", "fileName") = 0)
          OR ("kind" = 'upload'
            AND "fileName" IS NOT NULL
            AND num_nonnulls("sourceUrl", "repository", "path", "ref", "package", "version",
                             "checkedAt", "latestRevision") = 0)),
        CONSTRAINT "CHK_bot_skill_origin_trust_source" CHECK ("kind" = 'github' OR "trust" = 'community')
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "bot_skill_file" (
        "skillId"        uuid NOT NULL,
        "organizationId" uuid NOT NULL,
        "path"           character varying(512) NOT NULL,
        "content"        text NOT NULL,
        "size"           integer NOT NULL,
        "createdAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_skill_file" PRIMARY KEY ("organizationId", "skillId", "path"),
        CONSTRAINT "FK_bot_skill_file_skill" FOREIGN KEY ("organizationId", "skillId")
          REFERENCES "bot_skill"("organizationId", "id") ON DELETE CASCADE,
        CONSTRAINT "CHK_bot_skill_file_path"
          CHECK ("path" !~ '(^/|(^|/)\\.\\.(/|$))' AND "path" <> 'SKILL.md'),
        CONSTRAINT "CHK_bot_skill_file_size" CHECK ("size" BETWEEN 0 AND 262144)
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "bot_skill_file"`);
    await queryRunner.query(`DROP TABLE "bot_skill_origin"`);
    await queryRunner.query(
      `ALTER TABLE "bot_skill" DROP CONSTRAINT "UQ_bot_skill_organization_id"`,
    );
  }
}
