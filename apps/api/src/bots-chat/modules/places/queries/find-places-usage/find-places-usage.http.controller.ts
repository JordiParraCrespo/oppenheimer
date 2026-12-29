import { Controller, Get, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { PlacesUsage } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../../../authz/interceptors/access-scope.interceptor';
import { PlacesUsageResponseDto } from '../../dtos/places-usage.response.dto';
import { PlacesUsageResponseMapper } from '../../dtos/places-usage-response.mapper';
import { FindPlacesUsageQuery } from './find-places-usage.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('places-usage')
export class FindPlacesUsageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: PlacesUsageResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: "The workspace's Google Places calls this month",
    description:
      "Bots' Google Places calls in the current billing month (Pacific time), by the SKU Google bills them as, each beside the free calls a month Oppenheimer keeps the workspace within: a call past them is refused before it reaches Google.",
  })
  @ApiResponse({ status: 200, type: PlacesUsageResponseDto })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  async find(@CurrentAccessScope() scope: AccessScope): Promise<PlacesUsageResponseDto> {
    const usage = await this.queryBus.execute<FindPlacesUsageQuery, PlacesUsage>(
      new FindPlacesUsageQuery(scope),
    );
    return this.mapper.toResponse(usage);
  }
}
