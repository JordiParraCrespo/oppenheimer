import { describe, expect, it } from 'vitest';
import { SubscriptionEntity } from '../domain/subscription.entity';
import { SubscriptionMapper } from '../subscription.mapper';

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
  it('stores a name without the NUL Postgres would refuse with a 500', () => {
    const subscription = SubscriptionEntity.createNew({ ...props, name: 'Claude\u0000Max ' });
    expect(new SubscriptionMapper().toPersistence(subscription).name).toBe('ClaudeMax');
    expect(subscription.currency).toBe('USD');
  });

  it('announces every add, change and removal, which the consoles re-read on', () => {
    const subscription = SubscriptionEntity.createNew(props);
    subscription.edit({ priceCents: 10_000 });
    subscription.remove();
    expect(subscription.domainEvents).toHaveLength(3);
  });
});
