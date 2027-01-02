import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { KeysetPage } from '@oppenheimer/backend-ddd';
import { SCHEDULED_MAIL_PAGE_DEFAULT, SCHEDULED_MAIL_PAGE_MAX } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { MailSendEntity } from '../../domain/mail-send.entity';
import { MailSendResponseMapper } from '../../dtos/mail-send-response.mapper';
import { ScheduledMailPageResponseDto } from '../../dtos/scheduled-mail.response.dto';
import { FindScheduledMailQuery } from './find-scheduled-mail.query';
import { FindScheduledMailRequest } from './find-scheduled-mail.request.dto';

@ApiTags('Mail')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('mail')
export class FindScheduledMailHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: MailSendResponseMapper,
  ) {}

  @Get('scheduled')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Mail' })
  @RequireScopes('mail:read')
  @ApiOperation({
    summary: 'The caller’s scheduled mail',
    description: `One page of the messages the caller’s bots will send from their Gmail at a time, still waiting, soonest first: from which account, to whom, the subject and when. A page holds \`limit\` sends (${SCHEDULED_MAIL_PAGE_DEFAULT} unless asked, ${SCHEDULED_MAIL_PAGE_MAX} at most); send \`meta.nextCursor\` back as \`cursor\` for the later ones, until it is null. The walk goes by key, so a send scheduled or cancelled between two pages is never read twice.`,
  })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: SCHEDULED_MAIL_PAGE_DEFAULT })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiResponse({ status: 200, type: ScheduledMailPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindScheduledMailRequest,
  ): Promise<ScheduledMailPageResponseDto> {
    const page = await this.queryBus.execute<FindScheduledMailQuery, KeysetPage<MailSendEntity>>(
      new FindScheduledMailQuery({ scope, limit: query.limit, cursor: query.cursor }),
    );
    return this.mapper.toScheduledPageResponse(page, query.limit);
  }
}
