import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `subscription`: the paid plans a workspace keeps, entered by hand for
 * Analytics. A price in minor units of an ISO 4217 currency, a cycle, the day
 * of the first charge (every renewal is counted from it, so no row goes stale)
 * and a cancelled plan's last day. Goes with the workspace; read whole, by
 * `"organizationId"`. The owner role gains `manage Subscription`.
 */
export class AddSubscriptions1797707427074 implements MigrationInterface {
  name = 'AddSubscriptions1797707427074';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE subscription (
        id uuid DEFAULT gen_random_uuid() NOT NULL,
        "organizationId" uuid NOT NULL,
        name character varying(80) NOT NULL,
        "priceCents" integer NOT NULL,
        currency character(3) NOT NULL,
        cycle character varying(16) NOT NULL,
        "startedOn" date NOT NULL,
        "endsOn" date,
        "createdByUserId" uuid,
        "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
        "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
        CONSTRAINT "PK_subscription" PRIMARY KEY (id),
        CONSTRAINT "CHK_subscription_cycle" CHECK (cycle IN ('monthly', 'yearly')),
        CONSTRAINT "CHK_subscription_price" CHECK ("priceCents" >= 0),
        CONSTRAINT "CHK_subscription_currency" CHECK (currency ~ '^[A-Z]{3}$'),
        CONSTRAINT "CHK_subscription_dates" CHECK ("endsOn" IS NULL OR "endsOn" >= "startedOn"),
        CONSTRAINT "FK_subscription_organization" FOREIGN KEY ("organizationId") REFERENCES organization(id) ON DELETE CASCADE,
        CONSTRAINT "FK_subscription_created_by" FOREIGN KEY ("createdByUserId") REFERENCES "user"(id) ON DELETE SET NULL
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_subscription_organization" ON subscription USING btree ("organizationId", "startedOn")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_subscription_created_by" ON subscription USING btree ("createdByUserId") WHERE ("createdByUserId" IS NOT NULL)`,
    );
    await queryRunner.query(
      `UPDATE "role" SET permissions = permissions || $1::jsonb
        WHERE name = 'owner' AND "organizationId" IS NULL AND "isSystem"`,
      [JSON.stringify(OWNER_RULES)],
    );
    await queryRunner.query(`UPDATE "role_catalog_version" SET "version" = "version" + 1`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "role" SET permissions = (
         SELECT COALESCE(jsonb_agg(rule), '[]'::jsonb)
           FROM jsonb_array_elements(permissions) rule
          WHERE NOT (rule->>'subject' = ANY($1))
       )
       WHERE name = 'owner' AND "organizationId" IS NULL AND "isSystem"`,
      [OWNER_RULES.map((rule) => rule.subject)],
    );
    await queryRunner.query(`UPDATE "role_catalog_version" SET "version" = "version" + 1`);
    await queryRunner.query('DROP TABLE subscription');
  }
}

const OWNER_RULES = [
  {
    action: 'manage',
    subject: 'Subscription',
    conditions: { organizationId: '${activeOrganizationId}' },
  },
];
