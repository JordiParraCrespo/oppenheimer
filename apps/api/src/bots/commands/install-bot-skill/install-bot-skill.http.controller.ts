// `Express.Multer.File` is a global augmentation from `@types/multer`.
/// <reference types="multer" />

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
import { Throttle } from '@nestjs/throttler';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotSkillMapper } from '../../bot-skill.mapper';
import type { InstalledSkillRecord } from '../../database/bot-skill.repository.port';
import { SkillInstallProblemResponses } from '../../decorators/skill-install-problem-responses.decorator';
import type { BotSkillEntity } from '../../domain/bot-skill.entity';
import { BotSkillResponseDto } from '../../dtos/bot-skill.response.dto';
import { FindBotSkillQuery } from '../../queries/find-bot-skill/find-bot-skill.query';
import { FindBotSkillOriginsQuery } from '../../queries/find-bot-skill-origins/find-bot-skill-origins.query';
import { InstallBotSkillCommand } from './install-bot-skill.command';
import { InstallBotSkillRequest } from './install-bot-skill.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class InstallBotSkillHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BotSkillMapper,
  ) {}

  @Post(':id/skills/install')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Install a skill from a GitHub folder',
    description:
      'Reads the folder again at the revision its preview showed, scans it again, and installs it as the caller’s skill with its origin and files.',
  })
  @SkillInstallProblemResponses(true)
  @ApiResponse({ status: 201, type: BotSkillResponseDto })
  async installGithub(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: string,
    @Body() body: InstallBotSkillRequest,
  ): Promise<BotSkillResponseDto> {
    const { url, ...choices } = body;
    const skillId = await this.commandBus.execute<InstallBotSkillCommand, string>(
      new InstallBotSkillCommand({ scope, botId, source: { kind: 'github', url }, ...choices }),
    );
    return this.installed(scope, botId, skillId);
  }
  private async installed(
    scope: AccessScope,
    botId: string,
    skillId: string,
  ): Promise<BotSkillResponseDto> {
    const skill = await this.queryBus.execute<FindBotSkillQuery, BotSkillEntity>(
      new FindBotSkillQuery({ scope, botId, skill: { id: skillId } }),
    );
    const installed = await this.queryBus.execute<
      FindBotSkillOriginsQuery,
      Map<string, InstalledSkillRecord>
    >(new FindBotSkillOriginsQuery({ scope, botId }));
    return this.mapper.toResponse(skill, installed.get(skill.id) ?? null);
  }
}
