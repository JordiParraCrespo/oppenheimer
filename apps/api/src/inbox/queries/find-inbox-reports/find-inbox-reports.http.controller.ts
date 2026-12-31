import { Controller, Get, Query, Req, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { KeysetPage } from '@oppenheimer/backend-ddd';
import { INBOX_REPORT_STATUSES, INBOX_REPORTS_PAGE_MAX } from '@oppenheimer/shared';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import type { InboxReportEntity } from '../../domain/inbox-report.entity';
import { InboxReportPageResponseDto } from '../../dtos/inbox-report.response.dto';
import { InboxReportResponseMapper } from '../../dtos/inbox-report-response.mapper';
import { FindInboxReportsQuery } from './find-inbox-reports.query';
import { FindInboxReportsRequest } from './find-inbox-reports.request.dto';

@ApiTags('Inbox')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('inbox')
export class FindInboxReportsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: InboxReportResponseMapper,
  ) {}

  @Get('reports')
  @Version('1')
  @NoPolicy('reads the reports in the Inbox of the workspace the credential acts in')
  @RequireScopes('inbox-reports:read')
  @ApiOperation({
    summary: 'Inbox reports',
    description: `One page of the workspace's reports in one status, the newest first: the open ones, which wait on the owner, unless \`status=answered\`. A page holds \`limit\` reports (at most ${INBOX_REPORTS_PAGE_MAX}, which is also the default); send \`meta.nextCursor\` back as \`cursor\`, with the same \`status\`, for the next page, until it is null. The walk goes by key, so a report answered or posted between two pages is neither skipped nor read twice.`,
  })
  @ApiQuery({ name: 'status', required: false, enum: INBOX_REPORT_STATUSES })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: INBOX_REPORTS_PAGE_MAX })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiResponse({ status: 200, type: InboxReportPageResponseDto })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @Req() request: ScopedRequest,
    @Query() query: FindInboxReportsRequest,
  ): Promise<InboxReportPageResponseDto> {
    const status = query.status ?? 'open';
    const page = await this.queryBus.execute<FindInboxReportsQuery, KeysetPage<InboxReportEntity>>(
      new FindInboxReportsQuery(tenantOrganizationIdOf(request), status, query.limit, query.cursor),
    );
    return this.mapper.toPageResponse(page, status, query.limit);
  }
}
