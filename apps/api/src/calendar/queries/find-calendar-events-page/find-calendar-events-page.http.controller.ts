import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CALENDAR_RANGE_MAX_DAYS } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery } from '../../../config/list-page.dto';
import { ApiDayRangeQuery } from '../../decorators/api-day-range-query.decorator';
import type { CalendarEventEntity } from '../../domain/calendar-event.entity';
import { CalendarEventPageResponseDto } from '../../dtos/calendar-event.response.dto';
import { CalendarEventResponseMapper } from '../../dtos/calendar-event-response.mapper';
import { FindCalendarEventsPageQuery } from './find-calendar-events-page.query';
import { FindCalendarEventsPageRequest } from './find-calendar-events-page.request.dto';

@ApiTags('Calendar')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('calendar')
export class FindCalendarEventsPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: CalendarEventResponseMapper,
  ) {}

  @Get('events/page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Calendar' })
  @RequireScopes('calendar:read')
  @ApiOperation({
    summary: 'The workspace’s own events between two days, a page at a time',
    description: `Both days included, at most ${CALENDAR_RANGE_MAX_DAYS} of them; by day, all-day first, then by start. Send \`meta.nextCursor\` back as \`cursor\` until it is null to read every one.`,
  })
  @ApiDayRangeQuery()
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: CalendarEventPageResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Range too wide', code: 'CALENDAR_003' })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindCalendarEventsPageRequest,
  ): Promise<CalendarEventPageResponseDto> {
    const page = await this.queryBus.execute<
      FindCalendarEventsPageQuery,
      ListPage<CalendarEventEntity>
    >(
      new FindCalendarEventsPageQuery({
        scope,
        range: { from: query.from, to: query.to },
        page: query,
      }),
    );
    return this.mapper.toPageResponse(page, query.limit);
  }
}
