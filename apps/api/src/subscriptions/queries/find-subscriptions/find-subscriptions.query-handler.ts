import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { SubscriptionRepositoryPort } from '../../database/subscription.repository.port';
import type { SubscriptionEntity } from '../../domain/subscription.entity';
import { SUBSCRIPTION_REPOSITORY } from '../../subscriptions.di-tokens';
import { FindSubscriptionsQuery } from './find-subscriptions.query';

@QueryHandler(FindSubscriptionsQuery)
export class FindSubscriptionsQueryHandler
  implements IQueryHandler<FindSubscriptionsQuery, SubscriptionEntity[]>
{
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: SubscriptionRepositoryPort,
  ) {}

  execute({ scope }: FindSubscriptionsQuery): Promise<SubscriptionEntity[]> {
    return this.subscriptions.findAll(scope);
  }
}
