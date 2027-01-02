import {
  Body,
  Controller,
  Headers,
  Post,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { IDEMPOTENCY_KEY_MAX, type UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { MilestoneWithProgress } from '../../database/milestone.repository.port';
import { userActor } from '../../domain/plan-change.types';
import { MilestoneResponseDto } from '../../dtos/milestone.response.dto';
import { MilestoneResponseMapper } from '../../dtos/milestone-response.mapper';
import { FindMilestoneQuery } from '../../queries/find-milestone/find-milestone.query';
import { CreateMilestoneCommand } from './create-milestone.command';
import { CreateMilestoneRequest } from './create-milestone.request.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('milestones')
export class CreateMilestoneHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: MilestoneResponseMapper,
  ) {}

  @Post()
  @Version('1')
  @CheckPolicies({ action: 'create', subject: 'Task' })
  @RequireScopes('tasks:write')
  @ApiOperation({
    summary: 'Add a milestone to a project',
    description:
      'A milestone groups tasks of one project towards a date. The project must be active. Send an `Idempotency-Key` to retry safely: the same key answers the milestone the first request made.',
  })
  @ApiResponse({ status: 201, type: MilestoneResponseDto })
  @ApiProblemResponse({
    status: 400,
    description:
      'No active workspace, an invalid body, or a name that its emoji, which count double, take past the limit',
    code: ['TENANT_001', 'VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  @ApiProblemResponse({
    status: 409,
    description: 'Project archived or missing',
    code: 'TASKS_004',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: `Up to ${IDEMPOTENCY_KEY_MAX} characters. A retried request with the same key answers the row the first one made.`,
  })
  @ApiProblemResponse({
    status: 404,
    description: 'The milestone was deleted meanwhile',
    code: 'TASKS_002',
  })
  async create(
    @CurrentAccessScope() scope: AccessScope,
    @CurrentUser('id') userId: UserId,
    @Body() body: CreateMilestoneRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<MilestoneResponseDto> {
    const milestoneId = await this.commandBus.execute<CreateMilestoneCommand, string>(
      new CreateMilestoneCommand({
        scope,
        actor: userActor(userId),
        idempotencyKey: idempotencyKey?.trim().slice(0, IDEMPOTENCY_KEY_MAX) || null,
        userId,
        input: body,
      }),
    );
    const { milestone, progress } = await this.queryBus.execute<
      FindMilestoneQuery,
      MilestoneWithProgress
    >(new FindMilestoneQuery({ scope, milestoneId }));
    return this.mapper.toResponse(milestone, progress);
  }
}
