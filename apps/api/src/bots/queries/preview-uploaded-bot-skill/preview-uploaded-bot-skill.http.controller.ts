// `Express.Multer.File` is a global augmentation from `@types/multer`.
/// <reference types="multer" />

import {
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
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
import {
  SkillInstallProblemResponses,
  SkillUploadBody,
} from '../../decorators/skill-install-problem-responses.decorator';
import { BotSkillInstallPreviewResponseDto } from '../../dtos/bot-skill-install-preview.response.dto';
import { SkillUploadInterceptor } from '../../interceptors/skill-upload.interceptor';
import { PreviewBotSkillInstallQuery } from '../preview-bot-skill-install/preview-bot-skill-install.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class PreviewUploadedBotSkillHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotSkillOriginMapper,
  ) {}

  @Post(':id/skills/install/preview/upload')
  @Version('1')
  @HttpCode(200)
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(SkillUploadInterceptor)
  @SkillUploadBody(false)
  @ApiOperation({
    summary: 'Read and scan an uploaded skill',
    description:
      'A zip of the skill’s folder, or its SKILL.md, of up to 2 MB. Checks the package limits and scans every file. Writes nothing.',
  })
  @SkillInstallProblemResponses(false)
  @ApiResponse({ status: 200, type: BotSkillInstallPreviewResponseDto })
  async previewUpload(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: string,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<BotSkillInstallPreviewResponseDto> {
    const read = await this.queryBus.execute<PreviewBotSkillInstallQuery, ReadSkill>(
      new PreviewBotSkillInstallQuery({
        scope,
        botId,
        source: { kind: 'upload', fileName: file.originalname, bytes: new Uint8Array(file.buffer) },
      }),
    );
    return this.mapper.toPreviewResponse(read);
  }
}
