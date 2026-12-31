import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { HostId, HostPreferencesDto } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../../../authz/interceptors/access-scope.interceptor';
import { HostPreferencesResponseDto } from '../../dtos/host-preferences.response.dto';
import { FindHostPreferencesQuery } from './find-host-preferences.query';

/**
 * In the sessions module rather than `hosts/`, beside the bots' reads and changes
 * of what a host allows, which are commands and queries of this module.
 */
@ApiTags('Hosts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('hosts')
export class FindHostPreferencesHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get(':id/preferences')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Host' })
  @RequireScopes('hosts:read')
  @ApiOperation({
    summary: 'Read a host’s settings',
    description:
      'Idle stop, agent updates, WhatsApp, Telegram, the device screen width and the release channel, as the host’s runner has them in effect now. `pinned` names the ones its environment sets on the host. Asked of the runner live; nothing is cached.',
  })
  @ApiResponse({ status: 200, type: HostPreferencesResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Host not found', code: 'HOSTS_001' })
  @ApiProblemResponse({ status: 409, description: 'Runner too old', code: 'SESSIONS_062' })
  @ApiProblemResponse({ status: 422, description: 'The host refused', code: 'SESSIONS_064' })
  @ApiProblemResponse({ status: 503, description: 'The host is offline', code: 'SESSIONS_061' })
  @ApiProblemResponse({ status: 504, description: 'No answer in time', code: 'SESSIONS_063' })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: HostId,
  ): Promise<HostPreferencesResponseDto> {
    return this.queryBus.execute<FindHostPreferencesQuery, HostPreferencesDto>(
      new FindHostPreferencesQuery(scope, id),
    );
  }
}
