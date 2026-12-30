import {
  googleCalendarConnectionResponseSchema,
  googleCalendarConnectStartResponseSchema,
} from '@oppenheimer/api-contracts/calendar';
import { createZodDto } from 'nestjs-zod';

/** One of the caller's Google accounts, as the sidebar lists it. Never the token. */
export class GoogleCalendarConnectionResponseDto extends createZodDto(
  googleCalendarConnectionResponseSchema,
) {}

/** Where Connect Google Calendar sends the browser. */
export class GoogleCalendarConnectStartResponseDto extends createZodDto(
  googleCalendarConnectStartResponseSchema,
) {}
