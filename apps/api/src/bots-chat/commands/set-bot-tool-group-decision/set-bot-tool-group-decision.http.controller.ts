import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import {
  BOT_TOOL_GROUPS,
  type BotId,
  type BotToolGroup,
  botToolGroupSchema,
} from '@oppenheimer/shared';
import { ZodValidationPipe } from 'nestjs-zod';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BotPermissionsView } from '../../domain/approvals/bot-tool-permission.policy';
import { BotPermissionRuleResponseMapper } from '../../dtos/bot-permission-rule-response.mapper';
import { BotPermissionsResponseDto } from '../../dtos/bot-permissions.response.dto';
import { BotToolPermissionResponseMapper } from '../../dtos/bot-tool-permission-response.mapper';
import { FindBotPermissionsQuery } from '../../queries/find-bot-permissions/find-bot-permissions.query';
import { SetBotToolGroupDecisionCommand } from './set-bot-tool-group-decision.command';
import { SetBotToolGroupDecisionRequest } from './set-bot-tool-group-decision.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class SetBotToolGroupDecisionHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly tools: BotToolPermissionResponseMapper,
    private readonly rules: BotPermissionRuleResponseMapper,
  ) {}

  @Put(':id/permissions/groups/:group')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Set what a bot may do with one group of tools',
    description:
      '`allow` runs the group’s tools without asking, but for the ones decided call by call, which ask where the owner had them on `ask` or `off`; `ask` raises a Needs input card before the ones that reach outside Oppenheimer, or before every one where none does but those decided call by call; `off` takes them all away; `default` has them follow the preset. It replaces what each tool of the group was set to. Standing grants and rules stay, so a call one of them covers still runs without a card. Answers the bot’s permissions as they now stand.',
  })
  @ApiParam({ name: 'group', enum: BOT_TOOL_GROUPS })
  @ApiResponse({ status: 200, type: BotPermissionsResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({
    status: 400,
    description: 'No such group, or an invalid body',
    code: 'VALIDATION_FAILED',
  })
  async set(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Param('group', new ZodValidationPipe(botToolGroupSchema)) group: BotToolGroup,
    @Body() body: SetBotToolGroupDecisionRequest,
  ): Promise<BotPermissionsResponseDto> {
    await this.commandBus.execute<SetBotToolGroupDecisionCommand, BotId>(
      new SetBotToolGroupDecisionCommand({ scope, botId, group, decision: body.decision }),
    );
    const view = await this.queryBus.execute<FindBotPermissionsQuery, BotPermissionsView>(
      new FindBotPermissionsQuery(scope, botId),
    );
    return this.tools.toPermissionsResponse(
      view,
      view.rules.map((rule) => this.rules.toResponse(rule)),
    );
  }
}
