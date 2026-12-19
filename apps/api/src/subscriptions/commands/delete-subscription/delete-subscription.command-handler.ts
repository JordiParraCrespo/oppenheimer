import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { SubscriptionRepositoryPort } from '../../database/subscription.repository.port';
import { SubscriptionsErrors } from '../../domain/subscriptions.errors';
import { SUBSCRIPTION_REPOSITORY } from '../../subscriptions.di-tokens';
import { DeleteSubscriptionCommand } from './delete-subscription.command';

/** Forgets a plan, and what it charged with it; cancelling one is `endsOn`. */
@CommandHandler(DeleteSubscriptionCommand)
export class DeleteSubscriptionCommandHandler
  implements ICommandHandler<DeleteSubscriptionCommand, AggregateID>
{
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: SubscriptionRepositoryPort,
  ) {}

  async execute({ scope, subscriptionId }: DeleteSubscriptionCommand): Promise<AggregateID> {
    const subscription = requireFound(
      await this.subscriptions.findOneById(scope, subscriptionId),
      SubscriptionsErrors.SUBSCRIPTION_NOT_FOUND,
      { detail: `No subscription with id ${subscriptionId}` },
    );
    subscription.remove();
    await this.subscriptions.delete(subscription);
    return subscription.id;
  }
}
