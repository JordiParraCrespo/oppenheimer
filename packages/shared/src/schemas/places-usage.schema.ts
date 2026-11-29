/**
 * What bots' Google Places calls a workspace has spent this month, kept
 * within Google's free monthly calls so the workspace's own Google Cloud
 * project is not billed for them (the owner's choice, 2026-11-29). Only
 * Oppenheimer's calls are counted: other use of the key or its billing
 * account spends the same free calls.
 *
 * Google bills Places API (New) by SKU, the richest field a call asks: a
 * search is Text Search Pro, a place without hours Place Details Pro, a
 * place with hours Place Details Enterprise. Each SKU has its own free calls
 * a month, counted in Google's billing month, which runs on Pacific time.
 */
export const PLACES_SKUS = [
  'text_search_pro',
  'place_details_pro',
  'place_details_enterprise',
] as const;
export type PlacesSku = (typeof PLACES_SKUS)[number];

/**
 * Google's free calls a month per SKU (its pricing list, 2026-11-29): the
 * most Oppenheimer makes on a workspace's key in a month.
 */
export const PLACES_FREE_CALLS: Readonly<Record<PlacesSku, number>> = Object.freeze({
  text_search_pro: 5_000,
  place_details_pro: 5_000,
  place_details_enterprise: 1_000,
});

/** The zone Google's billing month runs in. */
export const PLACES_BILLING_ZONE = 'America/Los_Angeles';

/** One SKU's calls this month, and how many are free. */
export interface PlacesSkuUsage {
  sku: PlacesSku;
  used: number;
  free: number;
}

/** A workspace's Places calls in the current billing month. */
export interface PlacesUsage {
  /** The billing month, `YYYY-MM`, on Pacific time. */
  month: string;
  /** When the next month's free calls start, ISO 8601. */
  resetsAt: string;
  skus: PlacesSkuUsage[];
}
