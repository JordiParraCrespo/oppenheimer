import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type OrganizationId, PLACES_SKUS, type PlacesSku } from '@oppenheimer/shared';
import type { Repository } from 'typeorm';
import { PlacesUsageOrmEntity } from './places-usage.orm-entity';
import type { PlacesUsageRepositoryPort } from './places-usage.repository.port';

/**
 * The count of bots' Google Places calls (`places_usage`). A reservation is
 * one upsert on the primary key that adds one only while the row is under
 * the cap; a refused one returns no row. Reads use the key's leading
 * columns, so both statements touch at most three rows.
 */
@Injectable()
export class PlacesUsageRepository implements PlacesUsageRepositoryPort {
  constructor(
    @InjectRepository(PlacesUsageOrmEntity)
    private readonly repository: Repository<PlacesUsageOrmEntity>,
  ) {}

  async reserve(
    organizationId: OrganizationId,
    firstDay: string,
    sku: PlacesSku,
    cap: number,
  ): Promise<boolean> {
    const rows: { calls: number }[] = await this.repository.query(
      `INSERT INTO "places_usage" ("organizationId", "month", "sku", "calls")
       SELECT $1, $2::date, $3, 1 WHERE $4::int > 0
       ON CONFLICT ("organizationId", "month", "sku")
       DO UPDATE SET "calls" = "places_usage"."calls" + 1, "updatedAt" = now()
       WHERE "places_usage"."calls" < $4::int
       RETURNING "calls"`,
      [organizationId, firstDay, sku, cap],
    );
    return rows.length === 1;
  }

  async findMonth(
    organizationId: OrganizationId,
    firstDay: string,
  ): Promise<Partial<Record<PlacesSku, number>>> {
    const rows: { sku: string; calls: number }[] = await this.repository.query(
      `SELECT "sku", "calls" FROM "places_usage" WHERE "organizationId" = $1 AND "month" = $2::date`,
      [organizationId, firstDay],
    );
    const calls: Partial<Record<PlacesSku, number>> = {};
    for (const row of rows) {
      const sku = PLACES_SKUS.find((known) => known === row.sku);
      if (sku) calls[sku] = Number(row.calls);
    }
    return calls;
  }
}
