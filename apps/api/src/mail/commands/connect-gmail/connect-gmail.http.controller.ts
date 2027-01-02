import { Body, Controller, Post, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { GmailConnectionResponseDto } from '../../dtos/gmail-connection.response.dto';
import { GmailConnectionResponseMapper } from '../../dtos/gmail-connection-response.mapper';
import {
  FindGmailConnectionQuery,
  type GmailConnectionView,
} from '../../queries/find-gmail-connection/find-gmail-connection.query';
import { ConnectGmailCommand } from './connect-gmail.command';
import { ConnectGmailRequest } from './connect-gmail.request.dto';

@ApiTags('Mail')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('mail')
export class ConnectGmailHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: GmailConnectionResponseMapper,
  ) {}

  @Post('gmail/connection')
  @Version('1')
  @CheckPolicies({ action: 'create', subject: 'Mail' })
  @RequireScopes('mail:write')
  @ApiOperation({
    summary: 'Finish connecting a Gmail account',
    description:
      'The `code` and `state` Google put on the redirect. The state is spent first; the code is exchanged once, and the refresh token is kept sealed. An account the caller already connected is reconnected in place, keeping its label; another is added, up to five.',
  })
  @ApiResponse({ status: 201, type: GmailConnectionResponseDto })
  @ApiProblemResponse({
    status: 429,
    description: "Gmail's rate limit was reached; try again after Retry-After",
    code: 'MAIL_008',
  })
  @ApiProblemResponse({ status: 400, description: 'State rejected', code: 'MAIL_005' })
  @ApiProblemResponse({ status: 400, description: 'Google refused', code: 'MAIL_006' })
  @ApiProblemResponse({
    status: 409,
    description: 'Five accounts already connected',
    code: 'MAIL_003',
  })
  @ApiProblemResponse({
    status: 409,
    description: 'The account was disconnected again meanwhile',
    code: 'MAIL_001',
  })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid body',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  @ApiProblemResponse({ status: 503, description: 'Not configured', code: 'MAIL_004' })
  async connect(
    @CurrentAccessScope() scope: AccessScope,
    @Body() body: ConnectGmailRequest,
  ): Promise<GmailConnectionResponseDto> {
    const id = await this.commandBus.execute<ConnectGmailCommand, AggregateID>(
      new ConnectGmailCommand({ scope, input: body }),
    );
    const connection = await this.queryBus.execute<FindGmailConnectionQuery, GmailConnectionView>(
      new FindGmailConnectionQuery({ scope, id }),
    );
    return this.mapper.toResponse(connection);
  }
}
