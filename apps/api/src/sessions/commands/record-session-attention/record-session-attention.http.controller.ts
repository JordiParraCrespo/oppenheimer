import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { SessionId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { RecordSessionAttentionCommand } from './record-session-attention.command';
import { RecordSessionAttentionRequest } from './record-session-attention.request.dto';

@ApiTags('Sessions')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('sessions')
export class RecordSessionAttentionHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Put(':id/attention/:spanId')
  @Version('1')
  @HttpCode(204)
  // The caller's own time on a session they can read, not a change to it.
  @CheckPolicies({ action: 'read', subject: 'Session' })
  @RequireScopes('sessions:write')
  @ApiOperation({
    summary: "Record the caller's time on a session",
    description:
      "One drawing of the session's pane in a console (`spanId`, made by the client), with its seconds per hour so far: visible (`openSeconds`) and attended (`attendedSeconds`, at most the visible ones). Totals, sent again as they grow: each is kept at the greatest value sent, so a retry never counts twice. An hour must start on the hour and not after the current one.",
  })
  @ApiResponse({ status: 204, description: 'Recorded' })
  @ApiProblemResponse({
    status: 404,
    description: 'Session not found, or the span is another person’s',
    code: 'SESSIONS_001',
  })
  @ApiProblemResponse({
    status: 400,
    description: 'Invalid body, or an hour that is off the hour, has not begun or is sent twice',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async recordAttention(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: SessionId,
    @Param('spanId', ParseUUIDPipe) spanId: string,
    @Body() body: RecordSessionAttentionRequest,
  ): Promise<void> {
    await this.commandBus.execute(
      new RecordSessionAttentionCommand({ scope, sessionId: id, spanId, buckets: body.buckets }),
    );
  }
}
