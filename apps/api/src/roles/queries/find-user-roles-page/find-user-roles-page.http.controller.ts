import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
  Version,
} from '@nestjs/common';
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
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import type { RoleEntity } from '../../domain/role.entity';
import { UserRolePageResponseDto } from '../../dtos/role.response.dto';
import { RoleResponseMapper } from '../../dtos/roles-response.mapper';
import { FindUserRolesPageQuery } from './find-user-roles-page.query';

@ApiTags('Roles')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('users')
export class FindUserRolesPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: RoleResponseMapper,
  ) {}

  @Get(':userId/roles/page')
  @Version('1')
  @CheckPolicies({ action: 'manage', subject: 'User' })
  @RequireScopes('roles:read')
  @ApiOperation({
    summary: "A user's assigned roles, a page at a time",
    description:
      'By name: the roles held globally, and those held in the workspace the request acts in. Send `meta.nextCursor` back as `cursor` until it is null to read every one. A user who holds none, or does not exist, answers an empty page.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: UserRolePageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description:
      'The limit is out of range, or this list issued no such cursor. An id that is not a UUID is a 400 with no code',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @Param('userId', ParseUUIDPipe) userId: UserId,
    @Req() request: ScopedRequest,
    @Query() query: ListPageRequestDto,
  ): Promise<UserRolePageResponseDto> {
    const page = await this.queryBus.execute<FindUserRolesPageQuery, ListPage<RoleEntity>>(
      new FindUserRolesPageQuery({
        userId,
        organizationId: tenantOrganizationIdOf(request),
        page: query,
      }),
    );
    return this.mapper.toPageResponse(page, query.limit);
  }
}
