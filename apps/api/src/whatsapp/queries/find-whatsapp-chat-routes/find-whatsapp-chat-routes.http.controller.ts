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
  WHATSAPP_CHAT_TABS,
  WHATSAPP_CHATS_MAX_LIMIT,
  WHATSAPP_CHATS_PAGE_SIZE,
  WHATSAPP_CHATS_QUERY_MAX,
} from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { WhatsappChatRoutePage } from '../../domain/whatsapp-chat-route.policy';
import { WhatsappChatGrantResponseMapper } from '../../dtos/whatsapp-chat-grant-response.mapper';
import { WhatsappChatRoutesResponseDto } from '../../dtos/whatsapp-chat-route.response.dto';
import { FindWhatsappChatRoutesQuery } from './find-whatsapp-chat-routes.query';
import { FindWhatsappChatRoutesRequest } from './find-whatsapp-chat-routes.request.dto';

@ApiTags('WhatsApp')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('whatsapp')
export class FindWhatsappChatRoutesHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: WhatsappChatGrantResponseMapper,
  ) {}

  @Get('accounts/:id/chats')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Whatsapp' })
  @RequireScopes('whatsapp:read')
  @ApiOperation({
    summary: 'List a WhatsApp number’s chats and who answers each, one page at a time',
    description:
      'Every chat of the number: the owner’s own first (once confirmed, always answered by the default bot), then every group and person it has seen (the most recently active first), then those its device reports with no message kept (groups, then people, by name), then any it allows that is neither (the oldest grant first), the chat’s id breaking ties so a chat is on one page only. Each comes with its grant: answered by a bot, by the number’s default, or by no one (`grant: null`). `tab` keeps groups or people (both when absent), `by` who answers, `q` the chats holding every word (in the name, a person’s number or the id, case aside). `meta.total` counts the narrowed chats, a page past the end answers the last page, and `meta.facets` says what each tab (with the words) and each `by` (with the words and the tab) would leave, and how many chats the number has and answers in all. The number’s chat with itself is not listed.',
  })
  @ApiParam({ name: 'id', format: 'uuid', description: 'The linked number.' })
  @ApiQuery({ name: 'tab', required: false, enum: WHATSAPP_CHAT_TABS })
  @ApiQuery({
    name: 'by',
    required: false,
    type: String,
    description: '`all` (the default), `answered`, `none`, `default`, or a bot’s id.',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    description: `Words, each to be found, case aside; at most ${WHATSAPP_CHATS_QUERY_MAX} characters.`,
  })
  @ApiQuery({
    name: 'except',
    required: false,
    type: String,
    format: 'uuid',
    description: 'A bot whose chats, and the owner’s own, are left out, counts and all.',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    example: WHATSAPP_CHATS_PAGE_SIZE,
    description: `At most ${WHATSAPP_CHATS_MAX_LIMIT}.`,
  })
  @ApiResponse({ status: 200, type: WhatsappChatRoutesResponseDto })
  @ApiProblemResponse({ status: 404, description: 'No such linked number', code: 'WHATSAPP_001' })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: FindWhatsappChatRoutesRequest,
  ): Promise<WhatsappChatRoutesResponseDto> {
    const page = await this.queryBus.execute<FindWhatsappChatRoutesQuery, WhatsappChatRoutePage>(
      new FindWhatsappChatRoutesQuery({ scope, accountId: id, request: query }),
    );
    return this.mapper.toRoutePageResponse(page);
  }
}
