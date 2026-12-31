import { GOOGLE_CALENDAR_READ_STATUSES } from '@oppenheimer/shared';
import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { calendarEventResponseSchema } from './calendar-event.response.schema.js';

/** A Google event, and the account it was read from. */
export const googleCalendarEventResponseSchema = calendarEventResponseSchema
  .extend({
    connectionId: uuidSchema.meta({
      description:
        'The connection it was read from; the first one read when two accounts share it.',
    }),
  })
  .meta({ id: 'GoogleCalendarEventResponseDto' });

/** How one account's read went. */
export const googleCalendarAccountReadResponseSchema = z
  .object({
    id: uuidSchema.meta({ description: 'The connection.' }),
    status: z.enum(GOOGLE_CALENDAR_READ_STATUSES).meta({
      description:
        '`revoked`: Google dropped the grant, reconnect it. `error`: Google did not answer for it this time.',
    }),
    stoppedShort: z.boolean().meta({
      description:
        'The account has more events in the range than one read takes: the latest ones are missing. Ask for fewer days.',
    }),
  })
  .meta({ id: 'GoogleCalendarAccountReadResponseDto' });

/** Every connected account's events for the range, each meeting once. */
export const googleCalendarEventsResponseSchema = z
  .object({
    events: z.array(googleCalendarEventResponseSchema),
    accounts: z
      .array(googleCalendarAccountReadResponseSchema)
      .meta({ description: 'One per connection: one account failing marks only itself.' }),
  })
  .meta({ id: 'GoogleCalendarEventsResponseDto' });
