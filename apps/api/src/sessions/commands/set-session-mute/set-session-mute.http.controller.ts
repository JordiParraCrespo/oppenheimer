import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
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
import { SessionResponseFactory } from '../../application/session-response.factory';
import type { SessionCommandResult } from '../../domain/session-command.types';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import { SessionResponseDto } from '../../dtos/session.response.dto';
import { FindSessionQuery } from '../../queries/find-session/find-session.query';
import { SetSessionMuteCommand } from './set-session-mute.command';
import { SetSessionMuteRequest } from './set-session-mute.request.dto';

@ApiTags('Sessions')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('sessions')
export class SetSessionMuteHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly responses: SessionResponseFactory,
  ) {}

  @Put(':id/mute')
  @Version('1')
  // The caller's own preference about a session they can read, not a change to it.
  @CheckPolicies({ action: 'read', subject: 'Session' })
  @RequireScopes('sessions:write')
  @ApiOperation({
    summary: 'Mute a session for the caller, or unmute it',
    description:
      'A muted session is never unattended for the caller (`unattended` is null) and raises none of their notifications; `muted` on the session says which. Kept per person on the server, so every browser, device, the extension and the CLI agree. Nothing on the host hears of it. Idempotent: asking for what already holds changes nothing.',
  })
  @ApiResponse({ status: 200, type: SessionResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Session not found', code: 'SESSIONS_001' })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async setMute(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: SessionId,
    @Body() body: SetSessionMuteRequest,
  ): Promise<SessionResponseDto> {
    const { sessionId } = await this.commandBus.execute<
      SetSessionMuteCommand,
      SessionCommandResult
    >(new SetSessionMuteCommand({ scope, sessionId: id, muted: body.muted }));
    const session = await this.queryBus.execute<FindSessionQuery, WorkSessionEntity>(
      new FindSessionQuery({ scope, sessionId }),
    );
    return this.responses.toResponse(scope, session);
  }
}
