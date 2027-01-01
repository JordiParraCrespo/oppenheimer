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
import { CommandBus } from '@nestjs/cqrs';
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
import { UpdateHostPreferencesCommand } from './update-host-preferences.command';
import { UpdateHostPreferencesRequest } from './update-host-preferences.request.dto';

/** Beside the read, for the reason it gives. */
@ApiTags('Hosts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('hosts')
export class UpdateHostPreferencesHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Put(':id/preferences')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Host' })
  @RequireScopes('hosts:write')
  @ApiOperation({
    summary: 'Change a host’s settings',
    description:
      'Each field given replaces the host’s choice; `default` clears it. A setting the runner’s environment pins on the host is left as it is. The runner saves the change and restarts to apply it (`restarting`); sessions keep running.',
  })
  @ApiResponse({ status: 200, type: HostPreferencesResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Host not found', code: 'HOSTS_001' })
  @ApiProblemResponse({ status: 409, description: 'Runner too old', code: 'SESSIONS_062' })
  @ApiProblemResponse({ status: 422, description: 'The host refused', code: 'SESSIONS_064' })
  @ApiProblemResponse({ status: 503, description: 'The host is offline', code: 'SESSIONS_061' })
  @ApiProblemResponse({ status: 504, description: 'No answer in time', code: 'SESSIONS_063' })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async update(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: HostId,
    @Body() body: UpdateHostPreferencesRequest,
  ): Promise<HostPreferencesResponseDto> {
    return this.commandBus.execute<UpdateHostPreferencesCommand, HostPreferencesDto>(
      new UpdateHostPreferencesCommand({ scope, hostId: id, change: body }),
    );
  }
}
