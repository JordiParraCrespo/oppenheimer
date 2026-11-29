import { Controller, Get, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { type AccessScope, requireTenant } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UtilityModelSettingsDto } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { UtilityModelResponseDto } from '../../dtos/utility-model.response.dto';
import { FindUtilityModelQuery } from './find-utility-model.query';

@ApiTags('Model providers')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('utility-model')
export class FindUtilityModelHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  @Version('1')
  // Beside the model providers in Settings, and guarded like them.
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: 'What the workspace’s titles and briefs run on',
    description:
      'The provider and model that name sessions and write pull request briefs: null is automatic (the server’s own model), `off` sends nothing. `available` lists the bot providers the workspace holds a credential for; `server` says whether automatic has a model to run on.',
  })
  @ApiResponse({ status: 200, type: UtilityModelResponseDto })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  async find(@CurrentAccessScope() scope: AccessScope): Promise<UtilityModelResponseDto> {
    requireTenant(scope);
    return this.queryBus.execute<FindUtilityModelQuery, UtilityModelSettingsDto>(
      new FindUtilityModelQuery(scope.organizationId),
    );
  }
}
