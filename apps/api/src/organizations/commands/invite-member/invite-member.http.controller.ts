import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import type { Request } from 'express';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { OrganizationScoped } from '../../../auth/decorators/organization-scoped.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { UsesBetterAuthSession } from '../../../auth/decorators/uses-better-auth-session.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { OrganizationInvitationProblemResponses } from '../../decorators/invitation-problem-responses.decorator';
import { InvitationResponseDto } from '../../dtos/organization.response.dto';
import { FindInvitationQuery } from '../../queries/find-invitation/find-invitation.query';
import { InviteMemberCommand } from './invite-member.command';
import { InviteMemberRequest } from './invite-member.request.dto';

@ApiTags('Organization invitations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@OrganizationInvitationProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('organizations')
export class InviteMemberHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post(':orgId/invitations')
  @Version('1')
  @RequireScopes('invitations:write')
  @OrganizationScoped('orgId')
  @CheckPolicies({ action: 'create', subject: 'Invitation' })
  // Every call sends an email, to an address the caller chooses.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Invite a member to an organization',
    description: 'Emails a link that works for two days. The person joins when they accept it.',
  })
  @ApiResponse({ status: 201, type: InvitationResponseDto })
  @ApiProblemResponse({ status: 429, description: 'Rate limit reached', code: 'RATE_001' })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async invite(
    @Req() req: Request,
    @Param('orgId', ParseUUIDPipe) orgId: OrganizationId,
    @Body() body: InviteMemberRequest,
  ): Promise<InvitationResponseDto> {
    const invitationId = await this.commandBus.execute<InviteMemberCommand, AggregateID>(
      new InviteMemberCommand({ headers: req.headers, organizationId: orgId, input: body }),
    );
    return this.queryBus.execute<FindInvitationQuery, InvitationResponseDto>(
      new FindInvitationQuery({ invitationId }),
    );
  }
}
