import { Controller, Get, Query, Req, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { Paginated } from '@oppenheimer/backend-ddd';
import { PAGINATION } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { RoleEntity } from '../../domain/role.entity';
import { PaginatedRolesResponseDto } from '../../dtos/role.response.dto';
import { RoleResponseMapper } from '../../dtos/roles-response.mapper';
import { FindRolesQuery } from './find-roles.query';
import { FindRolesRequest } from './find-roles.request.dto';

@ApiTags('Roles')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('roles')
export class FindRolesHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: RoleResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Role' })
  @RequireScopes('roles:read')
  @ApiOperation({
    summary: 'List all roles',
    description: 'By name: the global roles, and the active organization’s own.',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: 'Page number (default: 1)',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: `Items per page (default: ${PAGINATION.DEFAULT_LIMIT}, max: ${PAGINATION.MAX_LIMIT})`,
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    maxLength: 100,
    description: 'Search by role name or description; `%` and `_` match literally',
  })
  @ApiResponse({ status: 200, type: PaginatedRolesResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async findAll(@Query() query: FindRolesRequest, @Req() request: ScopedRequest) {
    const result = await this.queryBus.execute<FindRolesQuery, Paginated<RoleEntity>>(
      new FindRolesQuery({ ...query, organizationId: tenantOrganizationIdOf(request) }),
    );

    return this.mapper.toNumberedPageResponse(result);
  }
}
