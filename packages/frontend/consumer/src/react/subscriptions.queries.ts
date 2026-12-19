'use client';

import { useSuspenseQuery } from '@oppenheimer/frontend-core/react';
import type { SubscriptionEntity, SubscriptionInput } from '../modules/subscriptions';
import { useConsumerApp } from './context';
import { mutation } from './mutation';
import { subscriptionsKeys } from './subscriptions.keys';

/** The workspace's paid plans, cancelled ones included, under a Suspense `QueryState`. */
export function useSuspenseSubscriptions() {
  const app = useConsumerApp();
  return useSuspenseQuery<SubscriptionEntity[], Error>({
    queryKey: subscriptionsKeys.list(),
    queryFn: () => app.subscriptions.findAll(),
  });
}

export const useCreateSubscription = mutation<SubscriptionEntity, SubscriptionInput>({
  run: (app, input) => app.subscriptions.create(input),
  update: (queryClient) => queryClient.invalidateQueries({ queryKey: subscriptionsKeys.all }),
});

export interface UpdateSubscriptionVariables {
  id: string;
  input: Partial<SubscriptionInput>;
}

export const useUpdateSubscription = mutation<SubscriptionEntity, UpdateSubscriptionVariables>({
  run: (app, { id, input }) => app.subscriptions.update(id, input),
  update: (queryClient) => queryClient.invalidateQueries({ queryKey: subscriptionsKeys.all }),
});

export const useDeleteSubscription = mutation<void, string>({
  run: (app, id) => app.subscriptions.remove(id),
  update: (queryClient) => queryClient.invalidateQueries({ queryKey: subscriptionsKeys.all }),
});
