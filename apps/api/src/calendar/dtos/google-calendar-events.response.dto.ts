import {
  googleCalendarAccountReadResponseSchema,
  googleCalendarEventResponseSchema,
  googleCalendarEventsResponseSchema,
} from '@oppenheimer/api-contracts/calendar';
import { createZodDto } from 'nestjs-zod';

/** A Google event, and the account it was read from. */
export class GoogleCalendarEventResponseDto extends createZodDto(
  googleCalendarEventResponseSchema,
) {}

/** How one account's read went. */
export class GoogleCalendarAccountReadResponseDto extends createZodDto(
  googleCalendarAccountReadResponseSchema,
) {}

/** Every connected account's events for the range, each meeting once. */
export class GoogleCalendarEventsResponseDto extends createZodDto(
  googleCalendarEventsResponseSchema,
) {}
