import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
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
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery } from '../../../config/list-page.dto';
import type { SlackAccountEntity } from '../../domain/slack-account.entity';
import { SlackAccountPageResponseDto } from '../../dtos/slack-account.response.dto';
import { SlackAccountResponseMapper } from '../../dtos/slack-account-response.mapper';
import { FindSlackAccountsPageQuery } from './find-slack-accounts-page.query';
import { FindSlackAccountsPageRequest } from './find-slack-accounts-page.request.dto';

@ApiTags('Slack')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('slack')
export class FindSlackAccountsPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: SlackAccountResponseMapper,
  ) {}

  @Get('accounts/page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Slack' })
  @RequireScopes('slack:read')
  @ApiOperation({
    summary: 'Your bots’ Slack apps, a page at a time',
    description:
      'Oldest first, or one bot’s with `botId`: the bot each app is and the Slack workspace it is in. Never a token. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiQuery({
    name: 'botId',
    required: false,
    type: String,
    format: 'uuid',
    description: 'Only this bot’s app.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: SlackAccountPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindSlackAccountsPageRequest,
  ): Promise<SlackAccountPageResponseDto> {
    const page = await this.queryBus.execute<
      FindSlackAccountsPageQuery,
      ListPage<SlackAccountEntity>
    >(new FindSlackAccountsPageQuery({ scope, botId: query.botId, page: query }));
    return this.mapper.toPageResponse(page, query.limit);
  }
}
