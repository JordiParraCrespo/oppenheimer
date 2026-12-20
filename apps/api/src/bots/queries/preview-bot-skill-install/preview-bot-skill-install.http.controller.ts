// `Express.Multer.File` is a global augmentation from `@types/multer`.
/// <reference types="multer" />

import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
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
import type { ReadSkill } from '../../application/skill-install.resolver';
import { BotSkillOriginMapper } from '../../bot-skill-origin.mapper';
import { SkillInstallProblemResponses } from '../../decorators/skill-install-problem-responses.decorator';
import { BotSkillInstallPreviewResponseDto } from '../../dtos/bot-skill-install-preview.response.dto';
import { PreviewBotSkillInstallQuery } from './preview-bot-skill-install.query';
import { PreviewBotSkillInstallRequest } from './preview-bot-skill-install.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class PreviewBotSkillInstallHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotSkillOriginMapper,
  ) {}

  @Post(':id/skills/install/preview')
  @Version('1')
  @HttpCode(200)
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  // Each preview spends GitHub's anonymous hour: a person's pace, not a loop's.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Read and scan a skill from a GitHub folder',
    description:
      'Reads the folder at the commit its ref points at now, checks the package limits, scans every file and says what installing it needs. Writes nothing.',
  })
  @SkillInstallProblemResponses(false)
  @ApiResponse({ status: 200, type: BotSkillInstallPreviewResponseDto })
  async previewGithub(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: string,
    @Body() body: PreviewBotSkillInstallRequest,
  ): Promise<BotSkillInstallPreviewResponseDto> {
    const read = await this.queryBus.execute<PreviewBotSkillInstallQuery, ReadSkill>(
      new PreviewBotSkillInstallQuery({ scope, botId, source: { kind: 'github', url: body.url } }),
    );
    return this.mapper.toPreviewResponse(read);
  }
}
