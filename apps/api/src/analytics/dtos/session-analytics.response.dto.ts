import {
  sessionAgentStartsSchema,
  sessionAnalyticsFiguresSchema,
  sessionAnalyticsResponseSchema,
  sessionAnalyticsTotalsSchema,
  sessionHostCountSchema,
  sessionPlaceCountSchema,
  sessionSlowestHourSchema,
  sessionStartsByDaySchema,
  sessionWaitingDaySchema,
} from '@oppenheimer/api-contracts/analytics';
import { createZodDto } from 'nestjs-zod';

/** The range's headline figures. */
export class SessionAnalyticsTotalsDto extends createZodDto(sessionAnalyticsTotalsSchema) {}

export class SessionWaitingDayDto extends createZodDto(sessionWaitingDaySchema) {}

export class SessionSlowestHourDto extends createZodDto(sessionSlowestHourSchema) {}

export class SessionStartsByDayDto extends createZodDto(sessionStartsByDaySchema) {}

export class SessionAgentStartsDto extends createZodDto(sessionAgentStartsSchema) {}

export class SessionPlaceCountDto extends createZodDto(sessionPlaceCountSchema) {}

export class SessionHostCountDto extends createZodDto(sessionHostCountSchema) {}

/** The figures a session, project or task row of the tab's table carries. */
export class SessionAnalyticsFiguresDto extends createZodDto(sessionAnalyticsFiguresSchema) {}

/** `GET /analytics/sessions`: what the sessions did over a range of the reader's days. */
export class SessionAnalyticsResponseDto extends createZodDto(sessionAnalyticsResponseSchema) {}
