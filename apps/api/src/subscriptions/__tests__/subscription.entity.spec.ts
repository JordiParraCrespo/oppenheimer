import { describe, expect, it } from 'vitest';
import { SubscriptionEntity } from '../domain/subscription.entity';

const props = {
  organizationId: 'org',
  name: 'Claude Max',
  priceCents: 20_000,
  currency: 'usd',
  cycle: 'monthly' as const,
  startedOn: '2026-06-13',
  endsOn: null,
  createdByUserId: null,
};

describe('SubscriptionEntity', () => {
  it('strips a NUL from the name, which Postgres would refuse with a 500', () => {
    const subscription = SubscriptionEntity.createNew({ ...props, name: 'Claude\u0000 Max ' });
    expect(subscription.name).toBe('Claude Max');
    expect(subscription.currency).toBe('USD');
  });

  it('announces every add, change and removal, which the consoles re-read on', () => {
    const subscription = SubscriptionEntity.createNew(props);
    subscription.edit({ priceCents: 10_000 });
    subscription.remove();
    expect(subscription.domainEvents).toHaveLength(3);
  });
});
