import { Controller, Get, Param, ParseUUIDPipe, Req, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { RoleEntity } from '../../domain/role.entity';
import { RoleResponseDto } from '../../dtos/role.response.dto';
import { RoleResponseMapper } from '../../dtos/roles-response.mapper';
import { FindUserRolesQuery } from './find-user-roles.query';

@ApiTags('Roles')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('users')
export class FindUserRolesHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: RoleResponseMapper,
  ) {}

  @Get(':userId/roles')
  @Version('1')
  @CheckPolicies({ action: 'manage', subject: 'User' })
  @RequireScopes('roles:read')
  @ApiOperation({
    summary: "List a user's assigned roles",
    description:
      'By name: the roles held globally, and those held in the workspace the request acts in. A user who holds none, or does not exist, answers an empty list.',
  })
  @ApiResponse({ status: 200, type: [RoleResponseDto] })
  @ApiProblemResponse({ status: 400, description: 'The user id is not a UUID' })
  async findUserRoles(
    @Param('userId', ParseUUIDPipe) userId: UserId,
    @Req() request: ScopedRequest,
  ): Promise<RoleResponseDto[]> {
    const roles = await this.queryBus.execute<FindUserRolesQuery, RoleEntity[]>(
      new FindUserRolesQuery(userId, tenantOrganizationIdOf(request)),
    );
    return roles.map((role) => this.mapper.toResponse(role));
  }
}
