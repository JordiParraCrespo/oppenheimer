import type { OrganizationId, PlacesSku } from '@oppenheimer/shared';

/** Bots' Google Places calls, counted per workspace, billing month and SKU. */
export interface PlacesUsageRepositoryPort {
  /**
   * Counts one call against the workspace's month and SKU, unless the month
   * already holds `cap` of them: whether it was counted, decided in one
   * statement, so two calls at once never both take the last free one.
   */
  reserve(
    organizationId: OrganizationId,
    firstDay: string,
    sku: PlacesSku,
    cap: number,
  ): Promise<boolean>;
  /** The workspace's calls in the month, by SKU; a SKU with none is absent. */
  findMonth(
    organizationId: OrganizationId,
    firstDay: string,
  ): Promise<Partial<Record<PlacesSku, number>>>;
}
