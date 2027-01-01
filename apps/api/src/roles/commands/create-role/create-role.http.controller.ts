import { Body, Controller, Post, Req, UseGuards, Version } from '@nestjs/common';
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
import type { AbilityRequest } from '../../../roles/application/ability.factory';
import type { RoleEntity } from '../../domain/role.entity';
import { RoleResponseDto } from '../../dtos/role.response.dto';
import { RoleResponseMapper } from '../../dtos/roles-response.mapper';
import { FindRoleByIdQuery } from '../../queries/find-role-by-id/find-role-by-id.query';
import { CreateRoleCommand } from './create-role.command';
import { CreateRoleRequest } from './create-role.request.dto';

@ApiTags('Roles')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('roles')
export class CreateRoleHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: RoleResponseMapper,
  ) {}

  @Post()
  @Version('1')
  @CheckPolicies({ action: 'create', subject: 'Role' })
  @RequireScopes('roles:write')
  @ApiOperation({
    summary: 'Create role',
    description:
      'Created in the active organization; with none, a platform admin (`manage all`) creates a global role. Conditions compare fields with a value or with `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$nin`, `$all`, `$size`, `$exists`, `$regex` and `$elemMatch`; `$or`, `$and`, `$nor` and `$not` are refused.',
  })
  @ApiResponse({ status: 201, type: RoleResponseDto })
  @ApiProblemResponse({
    status: 404,
    description: 'The role was deleted before it could be read back',
    code: 'ROLE_001',
  })
  @ApiProblemResponse({
    status: 409,
    description: 'A role with this name already exists',
    code: 'ROLE_002',
  })
  @ApiProblemResponse({
    status: 400,
    description:
      'A rule is malformed, its conditions use something the permission engine ignores, or its action or subject is only spaces; or there is no active organization, and the caller cannot create a global role',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_NOT_PROVIDED', 'ROLE_008'],
  })
  @ApiProblemResponse({
    status: 403,
    description: 'The role grants more than the caller holds',
    code: 'ROLE_005',
  })
  async create(
    @Body() body: CreateRoleRequest,
    @CurrentUser() actor: { id: UserId; role?: string },
    @Req() request: ScopedRequest & AbilityRequest,
  ): Promise<RoleResponseDto> {
    const organizationId = tenantOrganizationIdOf(request);
    const roleId = await this.commandBus.execute<CreateRoleCommand, AggregateID>(
      new CreateRoleCommand({
        ...body,
        actorId: actor.id,
        actorRole: actor.role,
        organizationId,
        // Anyone else with no tenant gets ROLE_008; the handler checks
        // `manage all` again before writing a global role.
        global: organizationId === null && request.ability?.can('manage', 'all') === true,
      }),
    );
    const role = await this.queryBus.execute<FindRoleByIdQuery, RoleEntity>(
      new FindRoleByIdQuery(roleId, tenantOrganizationIdOf(request)),
    );
    return this.mapper.toResponse(role);
  }
}
