import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { RecordGoogleCalendarFindingsCommand } from '../../commands/record-google-calendar-findings/record-google-calendar-findings.command';
import { ApiDayRangeQuery } from '../../decorators/api-day-range-query.decorator';
import { CalendarEventResponseMapper } from '../../dtos/calendar-event-response.mapper';
import { GoogleCalendarEventsResponseDto } from '../../dtos/google-calendar-events.response.dto';
import {
  FindGoogleCalendarEventsQuery,
  type GoogleCalendarEventsRead,
} from './find-google-calendar-events.query';
import { FindGoogleCalendarEventsRequest } from './find-google-calendar-events.request.dto';

@ApiTags('Calendar')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('calendar')
export class FindGoogleCalendarEventsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
    private readonly mapper: CalendarEventResponseMapper,
  ) {}

  @Get('google/events')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Calendar' })
  @RequireScopes('calendar:read')
  @ApiOperation({
    summary: 'The caller’s Google Calendars between two days',
    description:
      'Every connected account, read through to Google in parallel and not stored; times in `timeZone`. A meeting invited to two of the accounts comes back once. One account failing marks only itself in `accounts`. Read-only: these events cannot be changed here.',
  })
  @ApiDayRangeQuery()
  @ApiQuery({
    name: 'timeZone',
    required: true,
    type: String,
    description: 'The IANA zone to read Google’s times in.',
  })
  @ApiResponse({ status: 200, type: GoogleCalendarEventsResponseDto })
  @ApiProblemResponse({
    status: 429,
    description: "Google Calendar's rate limit stopped every account; try again after Retry-After",
    code: 'CALENDAR_010',
  })
  @ApiProblemResponse({ status: 400, description: 'Range too wide', code: 'CALENDAR_003' })
  @ApiProblemResponse({ status: 503, description: 'Not configured', code: 'CALENDAR_004' })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindGoogleCalendarEventsRequest,
  ): Promise<GoogleCalendarEventsResponseDto> {
    const read = await this.queryBus.execute<
      FindGoogleCalendarEventsQuery,
      GoogleCalendarEventsRead
    >(new FindGoogleCalendarEventsQuery({ scope, range: query }));
    if (read.findings.length > 0) {
      await this.commandBus.execute(
        new RecordGoogleCalendarFindingsCommand({ findings: read.findings }),
      );
    }
    if (read.limited) throw read.limited;
    return this.mapper.toGoogleResponse(read);
  }
}
