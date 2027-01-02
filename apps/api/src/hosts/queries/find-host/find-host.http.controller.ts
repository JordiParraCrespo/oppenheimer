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
import type { HostId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { HostRead } from '../../application/overview/host-read.resolver';
import { HostResponseDto } from '../../dtos/host.response.dto';
import { HostResponseMapper } from '../../dtos/host-response.mapper';
import { FindHostQuery } from './find-host.query';

@ApiTags('Hosts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('hosts')
export class FindHostHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: HostResponseMapper,
  ) {}

  @Get(':id')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Host' })
  @RequireScopes('hosts:read')
  @ApiOperation({
    summary: 'Get one host',
    description:
      'The host as the list of hosts shows it: whether it is online, and what its runner last reported. A host the caller cannot see answers 404, as one that does not exist does.',
  })
  @ApiResponse({ status: 200, type: HostResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Host not found', code: 'HOSTS_001' })
  async get(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: HostId,
  ): Promise<HostResponseDto> {
    const overview = await this.queryBus.execute<FindHostQuery, HostRead>(
      new FindHostQuery({ scope, hostId: id }),
    );
    return this.mapper.toResponse(overview.host, overview);
  }
}
