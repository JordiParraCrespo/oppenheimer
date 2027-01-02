import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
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
import { UpdateGmailConnectionCommand } from './update-gmail-connection.command';
import { UpdateGmailConnectionRequest } from './update-gmail-connection.request.dto';

@ApiTags('Mail')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('mail')
export class UpdateGmailConnectionHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: GmailConnectionResponseMapper,
  ) {}

  @Patch('gmail/connections/:id')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Mail' })
  @RequireScopes('mail:write')
  @ApiOperation({
    summary: 'Rename a Gmail account',
    description:
      'What the caller and their bots call the account ("Personal", "Work"). A blank name falls back to its address.',
  })
  @ApiParam({ name: 'id', format: 'uuid', description: 'The connection.' })
  @ApiResponse({ status: 200, type: GmailConnectionResponseDto })
  @ApiProblemResponse({
    status: 409,
    description: 'No such connection of the caller’s',
    code: 'MAIL_001',
  })
  @ApiProblemResponse({
    status: 400,
    description: 'Invalid body, or a label that its emoji, which count double, take past the limit',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async update(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateGmailConnectionRequest,
  ): Promise<GmailConnectionResponseDto> {
    const connectionId = await this.commandBus.execute<UpdateGmailConnectionCommand, AggregateID>(
      new UpdateGmailConnectionCommand({ scope, connectionId: id, input: body }),
    );
    const connection = await this.queryBus.execute<FindGmailConnectionQuery, GmailConnectionView>(
      new FindGmailConnectionQuery({ scope, id: connectionId }),
    );
    return this.mapper.toResponse(connection);
  }
}
