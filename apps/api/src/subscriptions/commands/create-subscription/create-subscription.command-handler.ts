import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { SUBSCRIPTIONS_MAX } from '@oppenheimer/shared';
import type { SubscriptionRepositoryPort } from '../../database/subscription.repository.port';
import { endsOnOrAfterStart, SubscriptionEntity } from '../../domain/subscription.entity';
import { SubscriptionsErrors } from '../../domain/subscriptions.errors';
import { SUBSCRIPTION_REPOSITORY } from '../../subscriptions.di-tokens';
import { CreateSubscriptionCommand } from './create-subscription.command';

@CommandHandler(CreateSubscriptionCommand)
export class CreateSubscriptionCommandHandler
  implements ICommandHandler<CreateSubscriptionCommand, AggregateID>
{
  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: SubscriptionRepositoryPort,
  ) {}

  async execute({ scope, userId, input }: CreateSubscriptionCommand): Promise<AggregateID> {
    requireTenant(scope);
    const endsOn = input.endsOn ?? null;
    if (!endsOnOrAfterStart({ startedOn: input.startedOn, endsOn })) {
      throw new AppError(SubscriptionsErrors.ENDS_BEFORE_START, {
        detail: `${endsOn} is before ${input.startedOn}`,
      });
    }
    const subscription = SubscriptionEntity.createNew({
      organizationId: scope.organizationId,
      name: input.name,
      priceCents: input.priceCents,
      currency: input.currency,
      cycle: input.cycle,
      startedOn: input.startedOn,
      endsOn,
      createdByUserId: userId,
    });
    if (!(await this.subscriptions.insertWithinLimit(subscription, SUBSCRIPTIONS_MAX))) {
      throw new AppError(SubscriptionsErrors.LIMIT_REACHED, {
        detail: `A workspace keeps at most ${SUBSCRIPTIONS_MAX} subscriptions`,
      });
    }
    return subscription.id;
  }
}
