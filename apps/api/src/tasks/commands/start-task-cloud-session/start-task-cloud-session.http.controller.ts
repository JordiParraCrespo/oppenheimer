import {
  Body,
  Controller,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { TaskId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { SessionCommandResult } from '../../../sessions/domain/session-command.types';
import { PlanCaller, type PlanCallerOf } from '../../decorators/plan-caller.decorator';
import type { TaskEntity } from '../../domain/task.entity';
import { StartTaskSessionResponseDto } from '../../dtos/task.response.dto';
import { TaskResponseMapper } from '../../dtos/task-response.mapper';
import { FindTaskQuery } from '../../queries/find-task/find-task.query';
import { StartTaskSessionCommand } from '../start-task-session/start-task-session.command';
import { StartTaskCloudSessionRequest } from './start-task-cloud-session.request.dto';

@ApiTags('Tasks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('tasks')
export class StartTaskCloudSessionHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: TaskResponseMapper,
  ) {}

  @Post(':id/sessions/cloud')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Task' }, { action: 'create', subject: 'Session' })
  @RequireScopes('tasks:write', 'sessions:write')
  // The same limit as a cloud session from New session: each is a run billed to the caller's plan.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Start a cloud session from a task',
    description:
      '`POST /sessions/cloud`’s body under `cloud`: the vendor’s own agent (Cursor’s) on one repository, on the caller’s key for the vendor, with no host, filed under the task’s project. The session is linked to the task as `started`, and a task in Not started (`todo`) moves to the top of In progress if `seenStatus` is still its status, and the person (a browser session) takes up a task an agent made.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'A retry with the same key returns the session already started.',
  })
  @ApiResponse({ status: 201, type: StartTaskSessionResponseDto })
  @ApiProblemResponse({
    status: 404,
    description: 'Task not found, or a repository its GitHub installation does not cover',
    code: ['TASKS_001', 'GITHUB_010'],
  })
  @ApiProblemResponse({
    status: 409,
    description: 'Project archived, or no key stored for that provider',
    code: ['SESSIONS_006', 'CLOUD_AGENTS_004'],
  })
  @ApiProblemResponse({
    status: 422,
    description: 'The provider refused the stored key, or the launch as asked',
    code: ['CLOUD_AGENTS_005', 'CLOUD_AGENTS_010'],
  })
  @ApiProblemResponse({
    status: 429,
    description: 'Rate limit',
    code: ['RATE_001', 'CLOUD_AGENTS_007'],
  })
  @ApiProblemResponse({ status: 502, description: 'No answer', code: 'CLOUD_AGENTS_006' })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async start(
    @CurrentAccessScope() scope: AccessScope,
    @PlanCaller() caller: PlanCallerOf,
    @Param('id', ParseUUIDPipe) id: TaskId,
    @Body() body: StartTaskCloudSessionRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<StartTaskSessionResponseDto> {
    const { sessionId, hints }: SessionCommandResult = await this.commandBus.execute(
      new StartTaskSessionCommand({
        scope,
        ...caller,
        userId: caller.actor.userId,
        taskId: id,
        input: body,
        idempotencyKey: idempotencyKey?.trim() || null,
      }),
    );
    const task = await this.queryBus.execute<FindTaskQuery, TaskEntity>(
      new FindTaskQuery({ scope, taskId: id }),
    );
    return this.mapper.toStartedResponse(task, { sessionId, hints });
  }
}
