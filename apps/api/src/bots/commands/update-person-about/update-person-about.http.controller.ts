import { Body, Controller, Put, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { PersonAbout } from '../../domain/bot.types';
import { PersonAboutResponseDto } from '../../dtos/person-memory.response.dto';
import { PersonMemoryResponseMapper } from '../../dtos/person-memory-response.mapper';
import { FindPersonAboutQuery } from '../../queries/find-person-about/find-person-about.query';
import { UpdatePersonAboutCommand } from './update-person-about.command';
import { UpdatePersonAboutRequest } from './update-person-about.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-memory')
export class UpdatePersonAboutHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: PersonMemoryResponseMapper,
  ) {}

  @Put('person/about')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  @RequireScopes('bots:write')
  @ApiOperation({
    summary: 'Write what your bots know about you',
    description:
      'In the system prompt of every bot you made in the workspace. Your bots read it and never change it; an empty text clears it.',
  })
  @ApiResponse({ status: 200, type: PersonAboutResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid body',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async update(
    @CurrentAccessScope() scope: AccessScope,
    @Body() body: UpdatePersonAboutRequest,
  ): Promise<PersonAboutResponseDto> {
    await this.commandBus.execute<UpdatePersonAboutCommand, UserId>(
      new UpdatePersonAboutCommand({ scope, about: body.about }),
    );
    const about = await this.queryBus.execute<FindPersonAboutQuery, PersonAbout>(
      new FindPersonAboutQuery({ scope }),
    );
    return this.mapper.toResponse(about);
  }
}
