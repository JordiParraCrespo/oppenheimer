import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse, toPageMeta } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { ApiListFilterQueries } from '../../decorators/api-list-filter-queries.decorator';
import type { AutomationPage } from '../../domain/automation-read.types';
import { RoutinePageResponseDto } from '../../dtos/automation-page.response.dto';
import { AutomationResponseMapper } from '../../dtos/automation-response.mapper';
import { FindRoutinesQuery } from './find-routines.query';
import { FindRoutinesRequest } from './find-routines.request.dto';

@ApiTags('Automations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('automations')
export class FindRoutinesHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: AutomationResponseMapper,
  ) {}

  @Get('routines')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Automation' })
  @RequireScopes('automations:read')
  @ApiOperation({
    summary: 'List the workspace’s bot routines',
    description:
      'One page of every bot’s routines, oldest first, narrowed to a bot, a status, a trigger source and a search over the routine’s name; each with its bot, its triggers, whether it is on or running now, its next run and its latest run. `counts` is what each status would hold under the other filters; `facets` the bots and trigger sources some live routine has. Session automations are `GET /automations`; one bot’s routines are `GET /bots/{id}/routines`.',
  })
  @ApiListFilterQueries('botId', 'One bot’s routines')
  @ApiResponse({ status: 200, type: RoutinePageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'A filter is not one it takes, or `page` or `limit` is out of bounds',
    code: 'VALIDATION_FAILED',
  })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindRoutinesRequest,
  ): Promise<RoutinePageResponseDto> {
    const { page, limit, botId, status, trigger, q } = query;
    const listing = await this.queryBus.execute<FindRoutinesQuery, AutomationPage>(
      new FindRoutinesQuery({ scope, filter: { botId, status, trigger, q }, page, limit }),
    );
    return {
      data: listing.automations.map((routine) =>
        this.mapper.toRoutineResponse(
          routine,
          listing.digests.get(routine.id),
          listing.webhooks?.get(routine.id) ?? null,
        ),
      ),
      meta: toPageMeta({ count: listing.total, page, limit }),
      counts: listing.counts,
      facets: listing.facets,
    };
  }
}
