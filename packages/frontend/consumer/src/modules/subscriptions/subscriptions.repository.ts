import { heyApiSdk, type SubscriptionResponseDto } from '@oppenheimer/api-client';
import { callApi } from '@oppenheimer/frontend-core';
import { injectable } from 'inversify';
import type { SubscriptionEntity, SubscriptionInput } from './subscription.entity';
import { SubscriptionsErrors } from './subscriptions.errors';

function toSubscription(data: SubscriptionResponseDto): SubscriptionEntity {
  return {
    id: data.id,
    name: data.name,
    priceCents: data.priceCents,
    currency: data.currency,
    cycle: data.cycle,
    startedOn: data.startedOn,
    endsOn: data.endsOn ?? null,
  };
}

/** The workspace's paid plans, entered by hand for Analytics. */
@injectable()
export class SubscriptionsRepository {
  findAll(): Promise<SubscriptionEntity[]> {
    return callApi(SubscriptionsErrors.FETCH_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findSubscriptions());
      return data.map(toSubscription);
    });
  }

  create(input: SubscriptionInput): Promise<SubscriptionEntity> {
    return callApi(SubscriptionsErrors.SAVE_FAILED, async (api) => {
      return toSubscription(await api.body(heyApiSdk.createSubscription({ body: input })));
    });
  }

  update(id: string, input: Partial<SubscriptionInput>): Promise<SubscriptionEntity> {
    return callApi(SubscriptionsErrors.SAVE_FAILED, async (api) => {
      return toSubscription(
        await api.body(heyApiSdk.updateSubscription({ path: { id }, body: input })),
      );
    });
  }

  remove(id: string): Promise<void> {
    return callApi(SubscriptionsErrors.DELETE_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteSubscription({ path: { id } }));
    });
  }
}
