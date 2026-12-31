import {
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { BotId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { CancelBotFollowUpCommand } from './cancel-bot-follow-up.command';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class CancelBotFollowUpHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post(':id/follow-ups/:followUpId/cancel')
  @Version('1')
  @HttpCode(204)
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: "Cancel a bot's follow-up",
    description:
      'Stops a follow-up the bot promised: no check runs after it, a check already queued is cancelled and one running is stopped, so nothing it found reaches the chat. One that already ended is left as it is.',
  })
  @ApiResponse({ status: 204, description: 'The follow-up has ended.' })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({ status: 404, description: 'Follow-up not found', code: 'BOTS_051' })
  @ApiProblemResponse({
    status: 409,
    description: 'The follow-up kept changing; nothing was cancelled, so try again',
    code: 'GENERIC.VERSION_CONFLICT',
  })
  async cancel(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Param('followUpId', new ParseUUIDPipe()) followUpId: string,
  ): Promise<void> {
    await this.commandBus.execute(new CancelBotFollowUpCommand({ scope, botId, followUpId }));
  }
}
