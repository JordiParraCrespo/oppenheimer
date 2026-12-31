import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { RUN_HISTORY_DEFAULT_DAYS, RUN_RANGE_MAX_DAYS } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { RunHistory } from '../../domain/automation-read.types';
import { RunHistoryResponseDto } from '../../dtos/automation-run.response.dto';
import { AutomationRunResponseMapper } from '../../dtos/automation-run-response.mapper';
import { FindRunHistoryQuery } from './find-run-history.query';
import { FindRunHistoryRequest } from './find-run-history.request.dto';

@ApiTags('Automations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('automation-runs')
export class FindRunHistoryHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: AutomationRunResponseMapper,
  ) {}

  @Get('history')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Automation' })
  @RequireScopes('automations:read')
  @ApiOperation({
    summary: 'Run history by day',
    description:
      'One bucket per local day of the given zone, today last: runs that did not fail (running ones included) and runs that failed, under the same facets as the runs list.',
  })
  @ApiQuery({
    name: 'automationId',
    required: false,
    type: String,
    description: 'One automation’s runs',
  })
  @ApiQuery({ name: 'projectId', required: false, type: String, description: 'One project’s runs' })
  @ApiQuery({
    name: 'days',
    required: false,
    type: Number,
    description: `Default ${RUN_HISTORY_DEFAULT_DAYS}`,
  })
  @ApiQuery({
    name: 'from',
    required: false,
    type: String,
    description: `First day (\`YYYY-MM-DD\` in \`timezone\`), with \`to\`; together they win over \`days\`, ${RUN_RANGE_MAX_DAYS} days at most`,
  })
  @ApiQuery({
    name: 'to',
    required: false,
    type: String,
    description: 'Last day (`YYYY-MM-DD` in `timezone`), included',
  })
  @ApiQuery({
    name: 'timezone',
    required: false,
    type: String,
    description: 'The viewer’s IANA zone, whose midnights split the days. Default `UTC`',
  })
  @ApiResponse({ status: 200, type: RunHistoryResponseDto })
  @ApiProblemResponse({
    status: 400,
    description:
      'A filter is not one it takes, `days` is out of bounds, or `from` and `to` are not a range it takes',
    code: 'VALIDATION_FAILED',
  })
  async history(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindRunHistoryRequest,
  ): Promise<RunHistoryResponseDto> {
    const history = await this.queryBus.execute<FindRunHistoryQuery, RunHistory>(
      new FindRunHistoryQuery({ scope, filters: query }),
    );
    return this.mapper.toHistoryResponse(history);
  }
}
