import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bots' Google Places calls, counted per workspace, billing month and SKU,
 * so Oppenheimer never makes more of them in a month than Google gives free
 * (the owner's choice: a workspace's own Google Cloud project is never billed
 * for them).
 *
 * One row per workspace, month and SKU, and the primary key is that triple:
 * the one access pattern is the reservation before each call, an upsert on
 * it that adds one only while `"calls"` is under the cap, in one statement,
 * so two calls at once cannot both take the last free one. Settings reads a
 * workspace's rows for one month by the key's leading columns.
 *
 * `"month"` is the billing month's first day, a `date` on Google's Pacific
 * calendar. `"sku"` is checked against the three SKUs the tools' field masks
 * bill as, and `"calls"` never goes below zero. A row goes with its
 * workspace. Three rows a workspace a month: no retention job; a month's row
 * is kept as its history.
 */
export class AddPlacesUsage1795956948220 implements MigrationInterface {
  name = 'AddPlacesUsage1795956948220';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "places_usage" (
        "organizationId" uuid NOT NULL,
        "month" date NOT NULL,
        "sku" varchar(32) NOT NULL,
        "calls" integer NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_places_usage" PRIMARY KEY ("organizationId", "month", "sku"),
        CONSTRAINT "FK_places_usage_organization" FOREIGN KEY ("organizationId")
          REFERENCES "organization"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_places_usage_sku" CHECK ("sku" IN ('text_search_pro', 'place_details_pro', 'place_details_enterprise')),
        CONSTRAINT "CHK_places_usage_calls" CHECK ("calls" >= 0)
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "places_usage"`);
  }
}
