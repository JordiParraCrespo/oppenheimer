import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../../../__tests__/integration-services';
import { PlacesUsageOrmEntity } from '../database/places-usage.orm-entity';
import { PlacesUsageRepository } from '../database/places-usage.repository';

/**
 * The Places call count on a real Postgres, through its repository: a
 * reservation adds one only while the month is under the cap, so the call
 * past the free calls is refused; two reservations racing for the last free
 * call give it to exactly one; another month, SKU or workspace is counted
 * apart; and a workspace's rows go with it. What the tools do with a refusal
 * is `bot-places-tools.factory.spec.ts`.
 */
describe('places usage (integration)', () => {
  let dataSource: DataSource;
  let usage: PlacesUsageRepository;
  let organizationId: OrganizationId;

  async function newOrganization(): Promise<OrganizationId> {
    const id = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [id, `acme-${id}`],
    );
    return id;
  }

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [PlacesUsageOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();
    usage = new PlacesUsageRepository(dataSource.getRepository(PlacesUsageOrmEntity));
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = await newOrganization();
  });

  it('counts calls up to the cap and refuses the one past it, counting nothing more', async () => {
    const taken: boolean[] = [];
    for (let call = 0; call < 4; call++) {
      taken.push(await usage.reserve(organizationId, '2026-11-01', 'place_details_enterprise', 3));
    }
    expect(taken).toEqual([true, true, true, false]);
    await expect(usage.findMonth(organizationId, '2026-11-01')).resolves.toEqual({
      place_details_enterprise: 3,
    });
  });

  it('gives the last free call to exactly one of two reservations at once', async () => {
    await usage.reserve(organizationId, '2026-11-01', 'text_search_pro', 2);
    const raced = await Promise.all([
      usage.reserve(organizationId, '2026-11-01', 'text_search_pro', 2),
      usage.reserve(organizationId, '2026-11-01', 'text_search_pro', 2),
    ]);
    expect(raced.filter(Boolean)).toHaveLength(1);
    await expect(usage.findMonth(organizationId, '2026-11-01')).resolves.toEqual({
      text_search_pro: 2,
    });
  });

  it('counts each month, SKU and workspace apart', async () => {
    const other = await newOrganization();
    await usage.reserve(organizationId, '2026-11-01', 'text_search_pro', 1);
    expect(await usage.reserve(organizationId, '2026-11-01', 'text_search_pro', 1)).toBe(false);
    expect(await usage.reserve(organizationId, '2026-12-01', 'text_search_pro', 1)).toBe(true);
    expect(await usage.reserve(organizationId, '2026-11-01', 'place_details_pro', 1)).toBe(true);
    expect(await usage.reserve(other, '2026-11-01', 'text_search_pro', 1)).toBe(true);
    await expect(usage.findMonth(organizationId, '2026-11-01')).resolves.toEqual({
      text_search_pro: 1,
      place_details_pro: 1,
    });
  });

  it('refuses every call when the cap is zero, storing no row', async () => {
    expect(await usage.reserve(organizationId, '2026-11-01', 'text_search_pro', 0)).toBe(false);
    await expect(usage.findMonth(organizationId, '2026-11-01')).resolves.toEqual({});
  });

  it('removes a workspace’s counts with the workspace', async () => {
    await usage.reserve(organizationId, '2026-11-01', 'text_search_pro', 5);
    await dataSource.query(`DELETE FROM "organization" WHERE "id" = $1`, [organizationId]);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM "places_usage" WHERE "organizationId" = $1`,
      [organizationId],
    );
    expect(count).toBe(0);
  });
});
