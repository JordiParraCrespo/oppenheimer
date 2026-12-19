import type { AccessScope } from '@oppenheimer/backend-authz';
import type { Option } from 'oxide.ts';
import type { SubscriptionEntity } from '../domain/subscription.entity';

export interface SubscriptionRepositoryPort {
  /** Every plan the workspace keeps, by name. */
  findAll(scope: AccessScope): Promise<SubscriptionEntity[]>;
  findOneById(scope: AccessScope, id: string): Promise<Option<SubscriptionEntity>>;
  /** Adds the plan unless the workspace already keeps `limit`; false when it does. */
  insertWithinLimit(subscription: SubscriptionEntity, limit: number): Promise<boolean>;
  save(subscription: SubscriptionEntity): Promise<void>;
  delete(subscription: SubscriptionEntity): Promise<void>;
}
