import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import {
  codingAgentSchema,
  SESSION_SORTS,
  SESSION_STATES,
  SESSIONS_QUERY_MAX,
} from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { SessionResponseFactory } from '../../application/session-response.factory';
import type { SessionListPage } from '../../database/work-session.repository.port';
import { PaginatedSessionsResponseDto } from '../../dtos/session.response.dto';
import { FindSessionsQuery } from './find-sessions.query';
import { FindSessionsRequest } from './find-sessions.request.dto';

@ApiTags('Sessions')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('sessions')
export class FindSessionsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly responses: SessionResponseFactory,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Session' })
  @RequireScopes('sessions:read')
  @ApiOperation({
    summary: 'List the sessions in the caller’s workspace',
    description:
      'Last activity first unless `sort` says otherwise. Each session’s `state` is the derived group the sidebar shows; `lifecycle` is the stored fold of its log.',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: 'Page number (default: 1). Ignored when `cursor` is sent.',
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    type: String,
    description:
      'Opaque: the previous page’s `meta.nextCursor`, for the same `sort`. Walks without counting, and a session is never returned twice in one walk.',
  })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Sessions per page' })
  @ApiQuery({
    name: 'projectId',
    required: false,
    type: String,
    description: 'One project’s sessions',
  })
  @ApiQuery({ name: 'hostId', required: false, type: String, description: 'One host’s sessions' })
  @ApiQuery({
    name: 'state',
    required: false,
    enum: SESSION_STATES,
    description: 'The stored lifecycle, not the derived group.',
  })
  @ApiQuery({
    name: 'githubRepoId',
    required: false,
    type: Number,
    description: 'A live checkout of it',
  })
  @ApiQuery({
    name: 'resolved',
    required: false,
    enum: ['true', 'false'],
    description:
      '`false` keeps the live set, every session not closed (the console’s sidebar reads it whole); `true` keeps only the closed ones, which the sidebar reads a page at a time by `cursor`. Absent, both.',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    description: `Only the sessions whose name, project name or a checkout’s \`owner/repo\` holds it, case-insensitive and literally (\`%\` and \`_\` match themselves). At most ${SESSIONS_QUERY_MAX} characters.`,
  })
  @ApiQuery({
    name: 'unassigned',
    required: false,
    enum: ['true', 'false'],
    description:
      'With `q`: `true` when the term matches the label the reader sees for the Unassigned project, so its sessions match too. That label is in the reader’s language, which only the client knows.',
  })
  @ApiQuery({ name: 'agent', required: false, enum: codingAgentSchema.options })
  @ApiQuery({ name: 'sort', required: false, enum: SESSION_SORTS, description: 'Default `recent`' })
  @ApiResponse({ status: 200, type: PaginatedSessionsResponseDto })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindSessionsRequest,
  ): Promise<PaginatedSessionsResponseDto> {
    const result = await this.queryBus.execute<FindSessionsQuery, SessionListPage>(
      new FindSessionsQuery({ scope, ...query }),
    );
    const now = new Date();
    return {
      data: await this.responses.toResponses(scope, result.data, { now }),
      meta: this.responses.toPageMeta(result),
    };
  }
}
