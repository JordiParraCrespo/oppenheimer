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
import type { SessionId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../../../authz/interceptors/access-scope.interceptor';
import { SessionShareNotFoundError } from '../../application/sharing-errors.factory';
import { SessionShareResponseDto } from '../../dtos/session-share.response.dto';
import { SessionShareResponseMapper } from '../../dtos/session-share-response.mapper';
import {
  FindSessionShareQuery,
  type FoundSessionShare,
} from '../../queries/find-session-share/find-session-share.query';
import { SetSessionSharePeopleCommand } from './set-session-share-people.command';
import { SetSessionSharePeopleRequest } from './set-session-share-people.request.dto';

@ApiTags('Sessions')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('sessions')
export class SetSessionSharePeopleHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: SessionShareResponseMapper,
  ) {}

  @Patch(':id/share/people')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Session' })
  @RequireScopes('sessions:write')
  @ApiOperation({
    summary: 'Set who a session is shared with',
    description:
      'The people a share for specific people names, nothing else changed. To remove the last one, stop sharing.',
  })
  @ApiResponse({ status: 200, type: SessionShareResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Session not found', code: 'SESSIONS_001' })
  @ApiProblemResponse({ status: 404, description: 'Not shared', code: 'SESSIONS_021' })
  @ApiProblemResponse({
    status: 400,
    description: 'Invalid body, or the share is a link, which names no people',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async setPeople(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: SessionId,
    @Body() body: SetSessionSharePeopleRequest,
  ): Promise<SessionShareResponseDto> {
    await this.commandBus.execute(
      new SetSessionSharePeopleCommand({ scope, sessionId: id, people: body.people }),
    );
    const found = await this.queryBus.execute<FindSessionShareQuery, FoundSessionShare | null>(
      new FindSessionShareQuery({ scope, sessionId: id }),
    );
    if (!found) throw new SessionShareNotFoundError();
    return this.mapper.toResponse(found.share, found.owner);
  }
}
