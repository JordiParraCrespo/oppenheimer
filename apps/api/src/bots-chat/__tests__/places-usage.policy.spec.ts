import {
  placesBillingMonthOf,
  placesSkuOf,
  placesUsageOf,
} from '../domain/places/places-usage.policy';

/**
 * Which SKU a Places call is counted as, and which billing month a moment
 * falls in. What breaks it: a lookup with hours counted as the cheaper Pro
 * SKU (its 1,000 free calls would be overrun), or the month taken in UTC, so
 * the count starts again hours before Google's Pacific month does and the
 * last night of the month is billed.
 */
describe('placesSkuOf', () => {
  it('counts a search, a place and a place with hours as Google bills them', () => {
    expect(placesSkuOf({ kind: 'search' })).toBe('text_search_pro');
    expect(placesSkuOf({ kind: 'details', hours: false })).toBe('place_details_pro');
    expect(placesSkuOf({ kind: 'details', hours: true })).toBe('place_details_enterprise');
  });
});

describe('placesBillingMonthOf', () => {
  it('keeps the last Pacific evening of a month in that month, though UTC has moved on', () => {
    // 07:30 UTC on 1 December is 23:30 on 30 November in Los Angeles (PST, UTC−8).
    const billing = placesBillingMonthOf(new Date('2026-12-01T07:30:00Z'));
    expect(billing).toMatchObject({ month: '2026-11', firstDay: '2026-11-01' });
    expect(billing.resetsAt.toISOString()).toBe('2026-12-01T08:00:00.000Z');
  });

  it('starts the next month at Pacific midnight', () => {
    const billing = placesBillingMonthOf(new Date('2026-12-01T08:00:00Z'));
    expect(billing.month).toBe('2026-12');
    expect(billing.resetsAt.toISOString()).toBe('2027-01-01T08:00:00.000Z');
  });

  it('resets at Pacific midnight in daylight time too (PDT, UTC−7)', () => {
    expect(placesBillingMonthOf(new Date('2027-04-15T12:00:00Z')).resetsAt.toISOString()).toBe(
      '2027-05-01T07:00:00.000Z',
    );
  });
});

describe('placesUsageOf', () => {
  it('lists every SKU beside its free calls, one never called at 0', () => {
    const usage = placesUsageOf(placesBillingMonthOf(new Date('2026-11-29T12:00:00Z')), {
      place_details_enterprise: 12,
    });
    expect(usage).toEqual({
      month: '2026-11',
      resetsAt: '2026-12-01T08:00:00.000Z',
      skus: [
        { sku: 'text_search_pro', used: 0, free: 5000 },
        { sku: 'place_details_pro', used: 0, free: 5000 },
        { sku: 'place_details_enterprise', used: 12, free: 1000 },
      ],
    });
  });
});
