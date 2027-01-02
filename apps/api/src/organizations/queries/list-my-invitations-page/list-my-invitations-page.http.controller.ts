import { Controller, Get, Query, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentScope } from '../../../auth/decorators/current-scope.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import type { CredentialOwner, ScopeContext } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import { InvitationProblemResponses } from '../../decorators/invitation-problem-responses.decorator';
import type { Invitation } from '../../domain/invitation.types';
import { InvitationPageResponseDto } from '../../dtos/organization.response.dto';
import { OrganizationResponseMapper } from '../../dtos/organization-response.mapper';
import { ListMyInvitationsPageQuery } from './list-my-invitations-page.query';

@ApiTags('Invitations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@InvitationProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('invitations')
export class ListMyInvitationsPageHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('page')
  @NoPolicy('lists invitations addressed to the caller’s own email')
  @Version('1')
  @RequireScopes('invitations:read')
  @ApiOperation({
    summary: "The caller's pending invitations, a page at a time",
    description:
      'Addressed to your own email, which must be verified; newest first. Send `meta.nextCursor` back as `cursor` until it is null to read every one. A credential restricted to some organizations sees only theirs.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: InvitationPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentUser() user: CredentialOwner,
    @CurrentScope() scope: ScopeContext | null,
    @Query() query: ListPageRequestDto,
  ): Promise<InvitationPageResponseDto> {
    const page = await this.queryBus.execute<ListMyInvitationsPageQuery, ListPage<Invitation>>(
      new ListMyInvitationsPageQuery({
        email: user.email,
        emailVerified: user.emailVerified,
        resourceScope: scope?.resourceScope,
        page: query,
      }),
    );
    return OrganizationResponseMapper.toInvitationPage(page, query.limit);
  }
}
