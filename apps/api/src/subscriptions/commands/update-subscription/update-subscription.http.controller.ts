import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { SubscriptionEntity } from '../../domain/subscription.entity';
import { SubscriptionResponseDto } from '../../dtos/subscription.response.dto';
import { FindSubscriptionQuery } from '../../queries/find-subscription/find-subscription.query';
import { SubscriptionMapper } from '../../subscription.mapper';
import { UpdateSubscriptionCommand } from './update-subscription.command';
import { UpdateSubscriptionRequest } from './update-subscription.request.dto';

@ApiTags('Subscriptions')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('subscriptions')
export class UpdateSubscriptionHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: SubscriptionMapper,
  ) {}

  @Patch(':id')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Subscription' })
  @RequireScopes('subscriptions:write')
  @ApiOperation({
    summary: 'Change a subscription',
    description:
      'Absent fields stay. `endsOn` cancels the plan on that day; `null` renews it again.',
  })
  @ApiResponse({ status: 200, type: SubscriptionResponseDto })
  @ApiProblemResponse({
    status: 404,
    description: 'Subscription not found',
    code: 'SUBSCRIPTIONS_001',
  })
  @ApiProblemResponse({
    status: 400,
    description: 'Ends before it starts',
    code: 'SUBSCRIPTIONS_002',
  })
  async update(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateSubscriptionRequest,
  ): Promise<SubscriptionResponseDto> {
    await this.commandBus.execute(
      new UpdateSubscriptionCommand({ scope, subscriptionId: id, changes: body }),
    );
    const subscription = await this.queryBus.execute<FindSubscriptionQuery, SubscriptionEntity>(
      new FindSubscriptionQuery({ scope, subscriptionId: id }),
    );
    return this.mapper.toResponse(subscription);
  }
}
