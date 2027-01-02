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
import type { AggregateID } from '@oppenheimer/backend-ddd';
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
import { FindRoleByIdQuery } from '../../queries/find-role-by-id/find-role-by-id.query';
import { UpdateRolePermissionsCommand } from './update-role-permissions.command';
import { UpdateRolePermissionsRequest } from './update-role-permissions.request.dto';

@ApiTags('Roles')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('roles')
export class UpdateRolePermissionsHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: RoleResponseMapper,
  ) {}

  @Put(':id/permissions')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Role' })
  @RequireScopes('roles:write')
  @ApiOperation({
    summary: "Replace a role's permission set",
    description:
      'The rules sent become the whole set, for everyone who holds the role from their next request. Conditions compare fields with a value or with `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$nin`, `$all`, `$size`, `$exists`, `$regex` and `$elemMatch`; `$or`, `$and`, `$nor` and `$not` are refused.',
  })
  @ApiResponse({ status: 200, type: RoleResponseDto })
  @ApiProblemResponse({
    status: 400,
    description:
      'A rule is malformed, its conditions use something the permission engine ignores, or its action or subject is only spaces',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_NOT_PROVIDED'],
  })
  @ApiProblemResponse({
    status: 403,
    description:
      'The rules take full access from a system role that has it, or grant more than the caller holds; the role is not the active organization’s to edit; or it is the superadmin role and the caller is not one',
    code: ['ROLE_004', 'ROLE_005', 'ROLE_006', 'ROLE_009'],
  })
  @ApiProblemResponse({ status: 404, description: 'Role not found', code: 'ROLE_001' })
  async updatePermissions(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateRolePermissionsRequest,
    @CurrentUser() actor: { id: UserId; role?: string },
    @Req() request: ScopedRequest,
  ): Promise<RoleResponseDto> {
    const roleId = await this.commandBus.execute<UpdateRolePermissionsCommand, AggregateID>(
      new UpdateRolePermissionsCommand({
        roleId: id,
        permissions: body.permissions,
        actorId: actor.id,
        actorRole: actor.role,
        organizationId: tenantOrganizationIdOf(request),
      }),
    );
    const role = await this.queryBus.execute<FindRoleByIdQuery, RoleEntity>(
      new FindRoleByIdQuery(roleId, tenantOrganizationIdOf(request)),
    );
    return this.mapper.toResponse(role);
  }
}
