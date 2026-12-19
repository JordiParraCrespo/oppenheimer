import type { ErrorDefinition } from '@oppenheimer/backend-ddd';

export const SubscriptionsErrors = {
  /** Also a subscription in another workspace. */
  SUBSCRIPTION_NOT_FOUND: {
    code: 'SUBSCRIPTIONS_001',
    message: 'Subscription not found',
    httpStatus: 404,
  },
  /** A cancelled plan whose last day comes before its first charge. */
  ENDS_BEFORE_START: {
    code: 'SUBSCRIPTIONS_002',
    message: 'A subscription ends on or after its first charge',
    httpStatus: 400,
  },
  /** The workspace already keeps as many plans as it may. */
  LIMIT_REACHED: {
    code: 'SUBSCRIPTIONS_003',
    message: 'That is as many subscriptions as a workspace keeps',
    httpStatus: 409,
  },
} as const satisfies Record<string, ErrorDefinition>;
