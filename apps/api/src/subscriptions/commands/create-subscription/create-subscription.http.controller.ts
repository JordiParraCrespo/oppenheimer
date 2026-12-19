import { Body, Controller, Post, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { SubscriptionEntity } from '../../domain/subscription.entity';
import { SubscriptionResponseDto } from '../../dtos/subscription.response.dto';
import { FindSubscriptionQuery } from '../../queries/find-subscription/find-subscription.query';
import { SubscriptionMapper } from '../../subscription.mapper';
import { CreateSubscriptionCommand } from './create-subscription.command';
import { CreateSubscriptionRequest } from './create-subscription.request.dto';

@ApiTags('Subscriptions')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('subscriptions')
export class CreateSubscriptionHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: SubscriptionMapper,
  ) {}

  @Post()
  @Version('1')
  @CheckPolicies({ action: 'create', subject: 'Subscription' })
  @RequireScopes('subscriptions:write')
  @ApiOperation({
    summary: 'Add a subscription',
    description:
      'A paid plan: its price a cycle, the day of its first charge, and its last day once cancelled.',
  })
  @ApiResponse({ status: 201, type: SubscriptionResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'Ends before it starts',
    code: 'SUBSCRIPTIONS_002',
  })
  @ApiProblemResponse({
    status: 409,
    description: 'Too many subscriptions',
    code: 'SUBSCRIPTIONS_003',
  })
  async create(
    @CurrentAccessScope() scope: AccessScope,
    @CurrentUser('id') userId: string,
    @Body() body: CreateSubscriptionRequest,
  ): Promise<SubscriptionResponseDto> {
    const id = await this.commandBus.execute<CreateSubscriptionCommand, string>(
      new CreateSubscriptionCommand({ scope, userId, input: body }),
    );
    const subscription = await this.queryBus.execute<FindSubscriptionQuery, SubscriptionEntity>(
      new FindSubscriptionQuery({ scope, subscriptionId: id }),
    );
    return this.mapper.toResponse(subscription);
  }
}
