import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { BOT_PERMISSION_RULES_MAX, type BotId } from '@oppenheimer/shared';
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
import { CreateBotPermissionRuleCommand } from './create-bot-permission-rule.command';
import { CreateBotPermissionRuleRequest } from './create-bot-permission-rule.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class CreateBotPermissionRuleHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly tools: BotToolPermissionResponseMapper,
    private readonly rules: BotPermissionRuleResponseMapper,
  ) {}

  @Post(':id/permissions/rules')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Add a permission rule to a bot',
    description: `A sentence a reviewer reads before the bot’s asking calls: \`allow\` lets a matching call run without a card, \`ask\` makes one ask; when both match, \`ask\` wins. At most ${BOT_PERMISSION_RULES_MAX} per bot. Answers the bot’s permissions as they now stand.`,
  })
  @ApiResponse({ status: 201, type: BotPermissionsResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({
    status: 409,
    description: 'The bot holds as many rules as it can',
    code: 'BOTS_031',
  })
  @ApiProblemResponse({
    status: 400,
    description: 'Invalid body, or a text that its emoji, which count double, take past the limit',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async create(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Body() body: CreateBotPermissionRuleRequest,
  ): Promise<BotPermissionsResponseDto> {
    await this.commandBus.execute<CreateBotPermissionRuleCommand, string>(
      new CreateBotPermissionRuleCommand({ scope, botId, effect: body.effect, text: body.text }),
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
