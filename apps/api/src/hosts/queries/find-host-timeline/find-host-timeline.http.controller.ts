import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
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
import type { TimelinePage } from '../../database/host-metadata.repository.port';
import { decodeTimelineCursor } from '../../domain/host-timeline-cursor.policy';
import { HostTimelinePageResponseDto } from '../../dtos/host-metadata.response.dto';
import { HostMetadataResponseMapper } from '../../dtos/host-metadata-response.mapper';
import { FindHostTimelineQuery } from './find-host-timeline.query';
import { FindHostTimelineRequest } from './find-host-timeline.request.dto';

@ApiTags('Hosts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('hosts')
export class FindHostTimelineHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get(':id/timeline')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Host' })
  @RequireScopes('hosts:read')
  @ApiOperation({
    summary: 'A host’s timeline, newest first',
    description:
      'Paired, renamed, unpaired, what changed about the machine, the networks it moved between and its runner updates. Kept `RETENTION_HOST_TIMELINE_DAYS` (180 by default); an IP address leaves its entry `RETENTION_HOST_NETWORK_DAYS` (90 by default) after the host was last seen on it.',
  })
  @ApiResponse({ status: 200, type: HostTimelinePageResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Host not found', code: 'HOSTS_001' })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: HostId,
    @Query() query: FindHostTimelineRequest,
  ): Promise<HostTimelinePageResponseDto> {
    const page = await this.queryBus.execute<FindHostTimelineQuery, TimelinePage>(
      new FindHostTimelineQuery({
        scope,
        hostId: id,
        before: decodeTimelineCursor(query.before),
        limit: query.limit,
      }),
    );
    return HostMetadataResponseMapper.toTimelinePageResponse(page);
  }
}
