import type { SubscriptionEntity } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { centsOf, dayStyle, editsOf, subscriptionsView } from '../lib/subscriptions-view';

const plan = (over: Partial<SubscriptionEntity>): SubscriptionEntity => ({
  id: 'a',
  name: 'Claude Max',
  priceCents: 20_000,
  currency: 'USD',
  cycle: 'monthly',
  startedOn: '2026-06-13',
  endsOn: null,
  ...over,
});

describe('subscriptionsView', () => {
  it('never sums two currencies, and counts only charges inside the range', () => {
    const view = subscriptionsView(
      [plan({ id: 'a' }), plan({ id: 'b', name: 'Mistral', currency: 'EUR', priceCents: 1_500 })],
      { from: '2026-12-13', to: '2026-12-19' },
      '2026-12-19',
    );
    expect(view.spent).toEqual([
      { currency: 'USD', cents: 20_000 },
      { currency: 'EUR', cents: 1_500 },
    ]);
    expect(view.next?.renewsOn).toBe('2027-01-13');
  });

  it('leaves an ended plan out of what the plans cost a month', () => {
    const view = subscriptionsView(
      [plan({ endsOn: '2026-11-30' })],
      { from: '2026-12-13', to: '2026-12-19' },
      '2026-12-19',
    );
    expect(view.monthly).toEqual([]);
    expect(view.rows[0].status).toBe('ended');
  });
});

describe('editsOf', () => {
  it('sends only what the person changed, so another device’s change is kept', () => {
    const opened = plan({});
    expect(editsOf(opened, { ...opened, priceCents: 10_000 })).toEqual({ priceCents: 10_000 });
  });

  it('sends a cleared end as null, which renews the plan again', () => {
    const opened = plan({ endsOn: '2027-01-01' });
    expect(editsOf(opened, { ...opened, endsOn: undefined })).toEqual({ endsOn: null });
  });
});

describe('centsOf', () => {
  it('reads a comma as the decimal point and refuses three decimals', () => {
    expect(centsOf('19,99')).toBe(1_999);
    expect(Number.isNaN(centsOf('1.999'))).toBe(true);
  });

  it('shows the year on a renewal next year, so a yearly plan just charged does not read as last week', () => {
    expect(dayStyle('2027-12-17', '2026-12-19')).toBe('shortWithYear');
    expect(dayStyle('2026-12-25', '2026-12-19')).toBe('short');
  });
});
