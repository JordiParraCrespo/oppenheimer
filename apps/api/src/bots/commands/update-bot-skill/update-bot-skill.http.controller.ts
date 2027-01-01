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
import { UpdateBotSkillCommand } from './update-bot-skill.command';
import { UpdateBotSkillRequest } from './update-bot-skill.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class UpdateBotSkillHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotSkillResponseMapper,
  ) {}

  @Patch(':id/skills/:skillId')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: "Change a bot's skill",
    description:
      'A field left out stays as it was. An archived skill is kept but not offered to the bot, and a pinned one is never archived for being unused. With `baseRevision`, nothing is written over a skill whose words changed since that revision.',
  })
  @ApiResponse({ status: 200, type: BotSkillResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Skill not found', code: 'BOTS_038' })
  @ApiProblemResponse({ status: 409, description: 'The name is taken', code: 'BOTS_039' })
  @ApiProblemResponse({
    status: 409,
    description: 'The skill was changed since `baseRevision`',
    code: 'BOTS_058',
  })
  @ApiProblemResponse({
    status: 400,
    description:
      'Invalid body, a reserved name, a pinned skill archived, a skill that nobody could invoke, or a text that its emoji, which count double, take past the limit',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async update(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Param('skillId', new ParseUUIDPipe()) skillId: string,
    @Body() { baseRevision, ...change }: UpdateBotSkillRequest,
  ): Promise<BotSkillResponseDto> {
    await this.commandBus.execute<UpdateBotSkillCommand, string>(
      new UpdateBotSkillCommand({ scope, botId, skillId, change, baseRevision }),
    );
    const skill = await this.queryBus.execute<FindBotSkillQuery, BotSkillEntity>(
      new FindBotSkillQuery({ scope, botId, skill: { id: skillId } }),
    );
    return this.mapper.toResponse(skill);
  }
}
