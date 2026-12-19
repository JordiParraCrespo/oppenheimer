import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { SubscriptionRepositoryPort } from '../../database/subscription.repository.port';
import type { SubscriptionEntity } from '../../domain/subscription.entity';
import { SubscriptionsErrors } from '../../domain/subscriptions.errors';
import { SUBSCRIPTION_REPOSITORY } from '../../subscriptions.di-tokens';
import { FindSubscriptionQuery } from './find-subscription.query';

/** No route of its own: the writes read their answer back through it. */
@QueryHandler(FindSubscriptionQuery)
export class FindSubscriptionQueryHandler
  implements IQueryHandler<FindSubscriptionQuery, SubscriptionEntity>
{
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: SubscriptionRepositoryPort,
  ) {}

  async execute({ scope, subscriptionId }: FindSubscriptionQuery): Promise<SubscriptionEntity> {
    return requireFound(
      await this.subscriptions.findOneById(scope, subscriptionId),
      SubscriptionsErrors.SUBSCRIPTION_NOT_FOUND,
      { detail: `No subscription with id ${subscriptionId}` },
    );
  }
}
