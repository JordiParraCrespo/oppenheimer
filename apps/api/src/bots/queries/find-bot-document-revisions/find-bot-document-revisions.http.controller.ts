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
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import {
  BOT_DOCUMENT_NAMES,
  BOT_REVISIONS_PAGE_DEFAULT,
  BOT_REVISIONS_PAGE_MAX,
  type BotId,
} from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotDocumentResponseMapper } from '../../dtos/bot-document-response.mapper';
import { BotDocumentRevisionPageResponseDto } from '../../dtos/bot-document-revision.response.dto';
import {
  FindBotDocumentRevisionsQuery,
  type FindBotDocumentRevisionsResult,
} from './find-bot-document-revisions.query';
import { FindBotDocumentRevisionsRequest } from './find-bot-document-revisions.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotDocumentRevisionsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotDocumentResponseMapper,
  ) {}

  @Get(':id/documents/:name/revisions')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: 'Read a bot document’s revisions',
    description: `One page of the document's revisions, the newest first. A page holds \`limit\` revisions (${BOT_REVISIONS_PAGE_DEFAULT} unless asked, ${BOT_REVISIONS_PAGE_MAX} at most); send \`meta.nextCursor\` back as \`cursor\` for the older ones, until it is null. The walk goes by revision number, so a revision written between two pages is never read twice.`,
  })
  @ApiParam({ name: 'name', enum: BOT_DOCUMENT_NAMES })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: BOT_REVISIONS_PAGE_DEFAULT })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiResponse({ status: 200, type: BotDocumentRevisionPageResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  @ApiProblemResponse({ status: 404, description: 'Bot document not found', code: 'BOTS_005' })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
    @Param('name') name: string,
    @Query() query: FindBotDocumentRevisionsRequest,
  ): Promise<BotDocumentRevisionPageResponseDto> {
    const read = await this.queryBus.execute<
      FindBotDocumentRevisionsQuery,
      FindBotDocumentRevisionsResult
    >(
      new FindBotDocumentRevisionsQuery({
        scope,
        botId,
        name,
        limit: query.limit,
        cursor: query.cursor,
      }),
    );
    return this.mapper.revisionPageToResponse(read.page, read.name, query.limit);
  }
}
