import { Controller, Get, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { SubscriptionEntity } from '../../domain/subscription.entity';
import { SubscriptionResponseDto } from '../../dtos/subscription.response.dto';
import { SubscriptionMapper } from '../../subscription.mapper';
import { FindSubscriptionsQuery } from './find-subscriptions.query';

@ApiTags('Subscriptions')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('subscriptions')
export class FindSubscriptionsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: SubscriptionMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Subscription' })
  @RequireScopes('subscriptions:read')
  @ApiOperation({
    summary: 'List the workspace’s subscriptions',
    description: 'Every plan, cancelled ones included, by name; at most 100.',
  })
  @ApiResponse({ status: 200, type: [SubscriptionResponseDto] })
  async list(@CurrentAccessScope() scope: AccessScope): Promise<SubscriptionResponseDto[]> {
    const subscriptions = await this.queryBus.execute<FindSubscriptionsQuery, SubscriptionEntity[]>(
      new FindSubscriptionsQuery({ scope }),
    );
    return subscriptions.map((subscription) => this.mapper.toResponse(subscription));
  }
}
