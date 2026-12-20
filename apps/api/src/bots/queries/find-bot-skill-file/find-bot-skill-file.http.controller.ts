import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { SkillPackageFile } from '../../domain/bot-skill-package.policy';
import { BotSkillFileContentResponseDto } from '../../dtos/bot-skill-file-content.response.dto';
import { FindBotSkillFileQuery } from './find-bot-skill-file.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotSkillFileHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get(':id/skills/:skillId/file')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: 'Read a file an installed skill brought',
    description: 'Its text as installed. The path is a query parameter, since it holds slashes.',
  })
  @ApiQuery({ name: 'path', example: 'scripts/fill.py' })
  @ApiResponse({ status: 200, type: BotSkillFileContentResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({ status: 404, description: 'Skill not found', code: 'BOTS_038' })
  @ApiProblemResponse({ status: 404, description: 'No such file', code: 'BOTS_064' })
  async read(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: string,
    @Param('skillId', new ParseUUIDPipe()) skillId: string,
    @Query('path') path: string,
  ): Promise<BotSkillFileContentResponseDto> {
    const file = await this.queryBus.execute<FindBotSkillFileQuery, SkillPackageFile>(
      new FindBotSkillFileQuery({ scope, botId, skillId, path: String(path ?? '') }),
    );
    return { path: file.path, size: file.size, content: file.content };
  }
}
