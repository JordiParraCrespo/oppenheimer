import type { AccessScope } from '@oppenheimer/backend-authz';
import type { Option } from 'oxide.ts';
import type { SubscriptionEntity } from '../domain/subscription.entity';

export interface SubscriptionRepositoryPort {
  /** Every plan the workspace keeps, by name. */
  findAll(scope: AccessScope): Promise<SubscriptionEntity[]>;
  count(scope: AccessScope): Promise<number>;
  findOneById(scope: AccessScope, id: string): Promise<Option<SubscriptionEntity>>;
  insert(subscription: SubscriptionEntity): Promise<void>;
  save(subscription: SubscriptionEntity): Promise<void>;
  delete(subscription: SubscriptionEntity): Promise<void>;
}
