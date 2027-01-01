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
import type { UserId } from '@oppenheimer/shared';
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
import { UpdateMilestoneCommand } from './update-milestone.command';
import { UpdateMilestoneRequest } from './update-milestone.request.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('milestones')
export class UpdateMilestoneHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: MilestoneResponseMapper,
  ) {}

  @Patch(':id')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Task' })
  @RequireScopes('tasks:write')
  @ApiOperation({
    summary: 'Change a milestone',
    description: 'Its name, target date or project. Moving it to another project moves its tasks.',
  })
  @ApiResponse({ status: 200, type: MilestoneResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Milestone not found', code: 'TASKS_002' })
  @ApiProblemResponse({
    status: 409,
    description: 'Project archived or missing',
    code: 'TASKS_004',
  })
  @ApiProblemResponse({ status: 409, description: 'Changed since it was read', code: 'TASKS_008' })
  @ApiProblemResponse({
    status: 400,
    description:
      'Invalid body, a milestone that would start after it ends, or a text that its emoji, which count double, take past the limit',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async update(
    @CurrentAccessScope() scope: AccessScope,
    @CurrentUser('id') userId: UserId,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateMilestoneRequest,
  ): Promise<MilestoneResponseDto> {
    await this.commandBus.execute(
      new UpdateMilestoneCommand({
        scope,
        actor: userActor(userId),
        milestoneId: id,
        changes: body,
      }),
    );
    const { milestone, progress } = await this.queryBus.execute<
      FindMilestoneQuery,
      MilestoneWithProgress
    >(new FindMilestoneQuery({ scope, milestoneId: id }));
    return this.mapper.toResponse(milestone, progress);
  }
}
