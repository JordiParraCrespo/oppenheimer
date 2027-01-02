import { Controller, Param, ParseUUIDPipe, Post, Req, UseGuards, Version } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { Request } from 'express';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentScope } from '../../../auth/decorators/current-scope.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { UsesBetterAuthSession } from '../../../auth/decorators/uses-better-auth-session.decorator';
import type { ScopeContext } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { InvitationProblemResponses } from '../../decorators/invitation-problem-responses.decorator';
import { InvitationResponseDto } from '../../dtos/organization.response.dto';
import { FindInvitationQuery } from '../../queries/find-invitation/find-invitation.query';
import { RejectInvitationCommand } from './reject-invitation.command';

@ApiTags('Invitations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@InvitationProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('invitations')
export class RejectInvitationHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post(':id/reject')
  @NoPolicy('the caller acting on their own invitation')
  @Version('1')
  @RequireScopes('invitations:write')
  @ApiOperation({
    summary: 'Reject an invitation',
    description: 'Turns the invitation down for good; joining later takes a new one.',
  })
  @ApiResponse({ status: 201, type: InvitationResponseDto })
  async reject(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentScope() scope: ScopeContext | null,
  ): Promise<InvitationResponseDto> {
    await this.commandBus.execute<RejectInvitationCommand, AggregateID>(
      new RejectInvitationCommand({
        headers: req.headers,
        invitationId: id,
        resourceScope: scope?.resourceScope,
      }),
    );
    return this.queryBus.execute<FindInvitationQuery, InvitationResponseDto>(
      new FindInvitationQuery({ invitationId: id }),
    );
  }
}
