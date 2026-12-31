import { Controller, Get, Req, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import type { Scope, UserId } from '@oppenheimer/shared';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PermissionCatalogResponseDto } from '../../dtos/permission-catalog.response.dto';
import { PermissionCatalogResponseMapper } from '../../dtos/permission-catalog-response.mapper';
import { FindGrantablePermissionsQuery } from './find-grantable-permissions.query';

@ApiTags('API tokens')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('tokens')
export class FindGrantablePermissionsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('permissions')
  @NoPolicy('the catalog plus what this caller may grant, derived from their own ability')
  @Version('1')
  @RequireScopes('tokens:read')
  @ApiOperation({
    summary: 'List the permission catalog and what the caller may grant',
    description:
      'Drives the permission picker on the token-creation screen and the CLI’s --permissions validation.',
  })
  @ApiResponse({ status: 200, type: PermissionCatalogResponseDto })
  async permissions(
    @Req() request: ScopedRequest,
    @CurrentUser() user: { id: UserId; role?: string },
  ): Promise<PermissionCatalogResponseDto> {
    const grantable = await this.queryBus.execute<FindGrantablePermissionsQuery, Scope[]>(
      new FindGrantablePermissionsQuery({
        userId: user.id,
        role: user.role,
        organizationId: tenantOrganizationIdOf(request),
      }),
    );

    return PermissionCatalogResponseMapper.toResponse(grantable);
  }
}
