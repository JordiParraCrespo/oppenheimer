import {
  PLACES_BILLING_ZONE,
  PLACES_FREE_CALLS,
  PLACES_SKUS,
  type PlacesSku,
  type PlacesUsage,
} from '@oppenheimer/shared';

/**
 * Keeping bots' Google Places calls within Google's free monthly calls, so a
 * workspace's own Google Cloud project is never billed for them. A call is
 * counted against its SKU before it is sent, and one the month cannot hold is
 * not sent at all. A call is counted even if Google then fails it: the count
 * can only run ahead of Google's, never behind.
 *
 * The month is Google's billing month, on Pacific time, so the count never
 * starts again before Google's does. It counts only the calls Oppenheimer
 * makes: other use of the same key outside it is Google's to count.
 */

/** What Google bills a call as: by the richest field it asks for. */
export function placesSkuOf(
  call: { kind: 'search' } | { kind: 'details'; hours: boolean },
): PlacesSku {
  if (call.kind === 'search') return 'text_search_pro';
  return call.hours ? 'place_details_enterprise' : 'place_details_pro';
}

/** A billing month: `YYYY-MM`, the first day as `YYYY-MM-01`, and when the next one starts. */
export interface PlacesBillingMonth {
  month: string;
  firstDay: string;
  resetsAt: Date;
}

/** The billing month `now` falls in, on Pacific time. */
export function placesBillingMonthOf(now: Date): PlacesBillingMonth {
  const { year, month } = zonedYearMonth(now, PLACES_BILLING_ZONE);
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  const label = `${year}-${String(month).padStart(2, '0')}`;
  return {
    month: label,
    firstDay: `${label}-01`,
    resetsAt: zonedMonthStart(next.year, next.month, PLACES_BILLING_ZONE),
  };
}

/** A month's usage, every SKU listed (one with no calls at 0), each beside its free calls. */
export function placesUsageOf(
  billing: PlacesBillingMonth,
  calls: Partial<Record<PlacesSku, number>>,
): PlacesUsage {
  return {
    month: billing.month,
    resetsAt: billing.resetsAt.toISOString(),
    skus: PLACES_SKUS.map((sku) => ({
      sku,
      used: calls[sku] ?? 0,
      free: PLACES_FREE_CALLS[sku],
    })),
  };
}

function zonedYearMonth(at: Date, timeZone: string): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(at);
  const read = (type: 'year' | 'month') => Number(parts.find((part) => part.type === type)?.value);
  return { year: read('year'), month: read('month') };
}

/** How far `timeZone`'s wall clock is ahead of UTC at `at`, in milliseconds. */
function zoneOffsetMs(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(at));
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const wall = Date.UTC(
    read('year'),
    read('month') - 1,
    read('day'),
    read('hour'),
    read('minute'),
    read('second'),
  );
  return wall - Math.floor(at / 1000) * 1000;
}

/** The instant a month starts in `timeZone`: midnight on its first day there. */
function zonedMonthStart(year: number, month: number, timeZone: string): Date {
  const wallMidnight = Date.UTC(year, month - 1, 1);
  // Twice, so an offset that changes between the guess and the answer (a DST switch) is settled.
  let instant = wallMidnight - zoneOffsetMs(wallMidnight, timeZone);
  instant = wallMidnight - zoneOffsetMs(instant, timeZone);
  return new Date(instant);
}
