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
import type { BotId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BotSkillEntity } from '../../domain/skills/bot-skill.entity';
import { BotSkillResponseDto } from '../../dtos/bot-skill.response.dto';
import { BotSkillResponseMapper } from '../../dtos/bot-skill-response.mapper';
import { FindBotSkillQuery } from '../../queries/find-bot-skill/find-bot-skill.query';
import { CreateBotSkillCommand } from './create-bot-skill.command';
import { CreateBotSkillRequest } from './create-bot-skill.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class CreateBotSkillHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotSkillResponseMapper,
  ) {}

  @Post(':id/skills')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Give a bot a skill',
    description: 'A reusable way of doing one task, run as /<name> or by the bot when it fits.',
  })
  @ApiResponse({ status: 201, type: BotSkillResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({ status: 409, description: 'The name is taken', code: 'BOTS_039' })
  @ApiProblemResponse({
    status: 422,
    description: 'The bot has as many skills as it can keep',
    code: 'BOTS_040',
  })
  @ApiProblemResponse({
    status: 404,
    description: 'The skill was removed before it could be read back',
    code: 'BOTS_038',
  })
  @ApiProblemResponse({
    status: 400,
    description:
      'Invalid body, a reserved name, a skill that neither a person nor the bot could invoke, or a text that its emoji, which count double, take past the limit',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async create(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Body() body: CreateBotSkillRequest,
  ): Promise<BotSkillResponseDto> {
    const skillId = await this.commandBus.execute<CreateBotSkillCommand, string>(
      new CreateBotSkillCommand({ scope, botId, ...body }),
    );
    const skill = await this.queryBus.execute<FindBotSkillQuery, BotSkillEntity>(
      new FindBotSkillQuery({ scope, botId, skill: { id: skillId } }),
    );
    return this.mapper.toResponse(skill);
  }
}
