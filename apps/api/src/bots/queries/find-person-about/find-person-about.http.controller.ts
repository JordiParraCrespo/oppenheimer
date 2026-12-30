import { Controller, Get, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { PersonAbout } from '../../domain/bot.types';
import { PersonAboutResponseDto } from '../../dtos/person-memory.response.dto';
import { PersonMemoryResponseMapper } from '../../dtos/person-memory-response.mapper';
import { FindPersonAboutQuery } from './find-person-about.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-memory')
export class FindPersonAboutHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: PersonMemoryResponseMapper,
  ) {}

  @Get('person/about')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: 'Read what you wrote for your bots about yourself',
    description:
      'In the system prompt of every bot you made in the workspace; your bots never change it. The facts your bots learned about you are `GET /v1/bot-memory/person/facts`.',
  })
  @ApiResponse({ status: 200, type: PersonAboutResponseDto })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  async find(@CurrentAccessScope() scope: AccessScope): Promise<PersonAboutResponseDto> {
    const about = await this.queryBus.execute<FindPersonAboutQuery, PersonAbout>(
      new FindPersonAboutQuery({ scope }),
    );
    return this.mapper.toResponse(about);
  }
}
