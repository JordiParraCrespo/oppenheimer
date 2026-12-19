import { Module, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { CreateSubscriptionCommandHandler } from './commands/create-subscription/create-subscription.command-handler';
import { CreateSubscriptionHttpController } from './commands/create-subscription/create-subscription.http.controller';
import { DeleteSubscriptionCommandHandler } from './commands/delete-subscription/delete-subscription.command-handler';
import { DeleteSubscriptionHttpController } from './commands/delete-subscription/delete-subscription.http.controller';
import { UpdateSubscriptionCommandHandler } from './commands/update-subscription/update-subscription.command-handler';
import { UpdateSubscriptionHttpController } from './commands/update-subscription/update-subscription.http.controller';
import { SubscriptionOrmEntity } from './database/subscription.orm-entity';
import { SubscriptionRepository } from './database/subscription.repository';
import { FindSubscriptionQueryHandler } from './queries/find-subscription/find-subscription.query-handler';
import { FindSubscriptionsHttpController } from './queries/find-subscriptions/find-subscriptions.http.controller';
import { FindSubscriptionsQueryHandler } from './queries/find-subscriptions/find-subscriptions.query-handler';
import { SubscriptionMapper } from './subscription.mapper';
import { SUBSCRIPTION_REPOSITORY } from './subscriptions.di-tokens';
import { SubscriptionResource } from './subscriptions.resource';

const httpControllers = [
  FindSubscriptionsHttpController,
  CreateSubscriptionHttpController,
  UpdateSubscriptionHttpController,
  DeleteSubscriptionHttpController,
];

const commandHandlers: Provider[] = [
  CreateSubscriptionCommandHandler,
  UpdateSubscriptionCommandHandler,
  DeleteSubscriptionCommandHandler,
];
const queryHandlers: Provider[] = [FindSubscriptionsQueryHandler, FindSubscriptionQueryHandler];

/**
 * The paid plans the workspace keeps (Claude Max, ChatGPT Pro, a coding
 * plan), entered by hand for Analytics' AI → Subscriptions: what they cost and
 * when each renews. No agent reports its bill, so nothing here is metered.
 */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([SubscriptionOrmEntity]),
    AuthzKernelModule.forFeature([SubscriptionResource]),
  ],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    SubscriptionMapper,
    { provide: SUBSCRIPTION_REPOSITORY, useClass: SubscriptionRepository },
  ],
})
export class SubscriptionsModule {}
