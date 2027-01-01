import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
  UseGuards,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { RoleEntity } from '../../domain/role.entity';
import { RoleResponseDto } from '../../dtos/role.response.dto';
import { RoleResponseMapper } from '../../dtos/roles-response.mapper';
import { FindUserRolesQuery } from '../../queries/find-user-roles/find-user-roles.query';
import { AssignUserRolesCommand } from './assign-user-roles.command';
import { AssignUserRolesRequest } from './assign-user-roles.request.dto';

@ApiTags('Roles')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('users')
export class AssignUserRolesHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: RoleResponseMapper,
  ) {}

  @Put(':userId/roles')
  @Version('1')
  @CheckPolicies({ action: 'manage', subject: 'User' })
  @RequireScopes('roles:write')
  @ApiOperation({
    summary: "Replace a user's assigned roles",
    description:
      'Replaces the roles assigned in the workspace the request acts in, or the global ones when it acts in none; the others are kept, and are in the answer. Of two replacements at once, the later one stands.',
  })
  @ApiResponse({ status: 200, type: [RoleResponseDto] })
  @ApiProblemResponse({
    status: 404,
    description: 'User or role not found',
    code: ['USER_001', 'ROLE_001'],
  })
  @ApiProblemResponse({
    status: 403,
    description:
      'Assigning a role that grants more than the caller holds, or changing the roles of a superadmin without being one',
    code: ['ROLE_005', 'USER_005'],
  })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async assign(
    @Param('userId', ParseUUIDPipe) userId: UserId,
    @Body() body: AssignUserRolesRequest,
    @CurrentUser() actor: { id: UserId; role?: string },
    @Req() request: ScopedRequest,
  ): Promise<RoleResponseDto[]> {
    const organizationId = tenantOrganizationIdOf(request);
    await this.commandBus.execute<AssignUserRolesCommand, void>(
      new AssignUserRolesCommand({
        userId,
        roleIds: body.roleIds,
        organizationId,
        actorId: actor.id,
        actorRole: actor.role,
      }),
    );
    const roles = await this.queryBus.execute<FindUserRolesQuery, RoleEntity[]>(
      new FindUserRolesQuery(userId, organizationId),
    );
    return roles.map((role) => this.mapper.toResponse(role));
  }
}
