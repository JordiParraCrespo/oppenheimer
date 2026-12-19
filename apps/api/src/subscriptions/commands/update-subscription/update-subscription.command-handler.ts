import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { SubscriptionRepositoryPort } from '../../database/subscription.repository.port';
import { endsOnOrAfterStart } from '../../domain/subscription.entity';
import { SubscriptionsErrors } from '../../domain/subscriptions.errors';
import { SUBSCRIPTION_REPOSITORY } from '../../subscriptions.di-tokens';
import { UpdateSubscriptionCommand } from './update-subscription.command';

/** Changes a plan; the dates sent are checked with the ones kept. `endsOn: null` un-cancels it. */
@CommandHandler(UpdateSubscriptionCommand)
export class UpdateSubscriptionCommandHandler
  implements ICommandHandler<UpdateSubscriptionCommand, AggregateID>
{
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: SubscriptionRepositoryPort,
  ) {}

  async execute({
    scope,
    subscriptionId,
    changes,
  }: UpdateSubscriptionCommand): Promise<AggregateID> {
    const subscription = requireFound(
      await this.subscriptions.findOneById(scope, subscriptionId),
      SubscriptionsErrors.SUBSCRIPTION_NOT_FOUND,
      { detail: `No subscription with id ${subscriptionId}` },
    );
    const dates = {
      startedOn: changes.startedOn ?? subscription.startedOn,
      endsOn: changes.endsOn !== undefined ? changes.endsOn : subscription.endsOn,
    };
    if (!endsOnOrAfterStart(dates)) {
      throw new AppError(SubscriptionsErrors.ENDS_BEFORE_START, {
        detail: `${dates.endsOn} is before ${dates.startedOn}`,
      });
    }
    subscription.edit({ ...changes, endsOn: dates.endsOn });
    await this.subscriptions.save(subscription);
    return subscription.id;
  }
}
