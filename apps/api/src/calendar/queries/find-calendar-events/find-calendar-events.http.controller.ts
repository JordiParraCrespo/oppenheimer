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
import { ApiDayRangeQuery } from '../../decorators/api-day-range-query.decorator';
import type { CalendarEventEntity } from '../../domain/calendar-event.entity';
import { CalendarEventResponseDto } from '../../dtos/calendar-event.response.dto';
import { CalendarEventResponseMapper } from '../../dtos/calendar-event-response.mapper';
import { FindCalendarEventsQuery } from './find-calendar-events.query';
import { FindCalendarEventsRequest } from './find-calendar-events.request.dto';

@ApiTags('Calendar')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('calendar')
export class FindCalendarEventsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: CalendarEventResponseMapper,
  ) {}

  @Get('events')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Calendar' })
  @RequireScopes('calendar:read')
  @ApiOperation({
    summary: 'List the workspace’s own events between two days',
    description: `Both days included, at most ${CALENDAR_RANGE_MAX_DAYS} of them; by day, all-day first, then by start.`,
  })
  @ApiDayRangeQuery()
  @ApiResponse({ status: 200, type: [CalendarEventResponseDto] })
  @ApiProblemResponse({
    status: 400,
    description: 'Range too wide, or an invalid query',
    code: ['CALENDAR_003', 'VALIDATION_FAILED'],
  })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindCalendarEventsRequest,
  ): Promise<CalendarEventResponseDto[]> {
    const events = await this.queryBus.execute<FindCalendarEventsQuery, CalendarEventEntity[]>(
      new FindCalendarEventsQuery({ scope, from: query.from, to: query.to }),
    );
    return events.map((event) => this.mapper.toResponse(event));
  }
}
