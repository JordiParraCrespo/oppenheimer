import { calendarRangePageQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindCalendarEventsPageRequest extends createZodDto(calendarRangePageQuerySchema) {}
