import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { PERSON_FACTS_PAGE_DEFAULT, PERSON_FACTS_PAGE_MAX } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { PersonFactPageResponseDto } from '../../dtos/person-memory.response.dto';
import { PersonMemoryResponseMapper } from '../../dtos/person-memory-response.mapper';
import { FindPersonFactsQuery, type PersonFactPage } from './find-person-facts.query';
import { FindPersonFactsRequest } from './find-person-facts.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bot-memory')
export class FindPersonFactsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: PersonMemoryResponseMapper,
  ) {}

  @Get('person/facts')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: 'Read what your bots learned about you',
    description: `One page of the facts about you (\`scope: person\`) that any bot of yours keeps, newest first; each is changed on the bot that keeps it (\`botId\`). A page holds \`limit\` facts (${PERSON_FACTS_PAGE_DEFAULT} unless asked, ${PERSON_FACTS_PAGE_MAX} at most); send \`meta.nextCursor\` back as \`cursor\` for the older ones, until it is null. The walk goes by key, so a fact saved or forgotten between two pages is never read twice.`,
  })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: PERSON_FACTS_PAGE_DEFAULT })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiResponse({ status: 200, type: PersonFactPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindPersonFactsRequest,
  ): Promise<PersonFactPageResponseDto> {
    const page = await this.queryBus.execute<FindPersonFactsQuery, PersonFactPage>(
      new FindPersonFactsQuery({ scope, limit: query.limit, cursor: query.cursor }),
    );
    return this.mapper.toFactPageResponse(page, query.limit);
  }
}
