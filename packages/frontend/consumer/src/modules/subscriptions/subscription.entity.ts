import type {
  CreateSubscriptionDto,
  SubscriptionCycle,
} from '@oppenheimer/shared/schemas/subscription';

/** A paid plan the workspace keeps; its renewals come from `@oppenheimer/shared/subscriptions`. */
export interface SubscriptionEntity {
  id: string;
  name: string;
  /** Minor units of `currency`. */
  priceCents: number;
  /** ISO 4217. */
  currency: string;
  cycle: SubscriptionCycle;
  /** `YYYY-MM-DD`: the first charge. */
  startedOn: string;
  /** `YYYY-MM-DD`: a cancelled plan's last day. */
  endsOn: string | null;
}

export type SubscriptionInput = CreateSubscriptionDto;
