import {
  calendarEventPageResponseSchema,
  calendarEventResponseSchema,
} from '@oppenheimer/api-contracts/calendar';
import { createZodDto } from 'nestjs-zod';

/** An event as the month view draws it: wall-clock, on one day. */
export class CalendarEventResponseDto extends createZodDto(calendarEventResponseSchema) {}

/** One page of the workspace’s events between two days, in the order they happen. */
export class CalendarEventPageResponseDto extends createZodDto(calendarEventPageResponseSchema) {}
