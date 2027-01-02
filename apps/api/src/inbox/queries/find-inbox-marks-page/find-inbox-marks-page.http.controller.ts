import { Controller, Get, Query, Req, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import type { InboxMarkEntity } from '../../domain/inbox-mark.entity';
import { InboxMarkPageResponseDto } from '../../dtos/inbox-mark.response.dto';
import { InboxMarkResponseMapper } from '../../dtos/inbox-mark-response.mapper';
import { FindInboxMarksPageQuery } from './find-inbox-marks-page.query';

@ApiTags('Inbox')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('inbox')
export class FindInboxMarksPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: InboxMarkResponseMapper,
  ) {}

  @Get('marks/page')
  @Version('1')
  @NoPolicy('reads the caller’s own Inbox marks')
  @RequireScopes('inbox:read')
  @ApiOperation({
    summary: 'Your Inbox marks, a page at a time',
    description:
      'What you did to Inbox items in this workspace, the newest changed first and none cut off. A snooze whose end has passed is left out. A mark set again between two pages moves to the top, above the walk. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: InboxMarkPageResponseDto })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @Req() request: ScopedRequest,
    @CurrentUser('id') userId: UserId,
    @Query() query: ListPageRequestDto,
  ): Promise<InboxMarkPageResponseDto> {
    const page = await this.queryBus.execute<FindInboxMarksPageQuery, ListPage<InboxMarkEntity>>(
      new FindInboxMarksPageQuery({
        organizationId: tenantOrganizationIdOf(request),
        userId,
        page: query,
      }),
    );
    return this.mapper.toPageResponse(page, query.limit);
  }
}
