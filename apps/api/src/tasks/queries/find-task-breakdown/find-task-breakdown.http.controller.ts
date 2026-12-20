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
import type { TaskBreakdown } from '../../database/task.repository.port';
import { TaskBreakdownResponseDto } from '../../dtos/task.response.dto';
import { FindTaskBreakdownQuery } from './find-task-breakdown.query';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('plan')
export class FindTaskBreakdownHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('breakdown')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Task' })
  @RequireScopes('tasks:read')
  @ApiOperation({
    summary: 'The tasks counted by project and by milestone',
    description:
      'How many tasks the workspace holds, and per project and per milestone how many there are and how many are done: what Plan’s filters and the milestones timeline count, without reading a task. A project or milestone with no task has no row.',
  })
  @ApiResponse({ status: 200, type: TaskBreakdownResponseDto })
  findBreakdown(@CurrentAccessScope() scope: AccessScope): Promise<TaskBreakdownResponseDto> {
    return this.queryBus.execute<FindTaskBreakdownQuery, TaskBreakdown>(
      new FindTaskBreakdownQuery({ scope }),
    );
  }
}
