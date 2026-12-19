import type { ErrorDefinition } from '@oppenheimer/frontend-core';

/** Client-side fallbacks, used only when the API answered with no problem document. */
export const SubscriptionsErrors = {
  FETCH_FAILED: { code: 'SUBSCRIPTIONS_CLIENT_001', message: 'Failed to load the subscriptions' },
  SAVE_FAILED: { code: 'SUBSCRIPTIONS_CLIENT_002', message: 'Failed to save the subscription' },
  DELETE_FAILED: { code: 'SUBSCRIPTIONS_CLIENT_003', message: 'Failed to remove the subscription' },
} as const satisfies Record<string, ErrorDefinition>;
