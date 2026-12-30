import { GOOGLE_CALENDAR_ACCOUNTS_MAX } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One of the caller's Google accounts, as the sidebar lists it. Never the token. */
export const googleCalendarConnectionResponseSchema = z
  .object({
    id: uuidSchema,
    accountEmail: z.string().meta({ example: 'ana@example.com' }),
    status: z.enum(['active', 'revoked']).meta({
      description: '`revoked` when Google dropped the grant: the account offers Reconnect.',
    }),
    colorIndex: z
      .number()
      .min(0)
      .max(GOOGLE_CALENDAR_ACCOUNTS_MAX - 1)
      .meta({
        description:
          'The account’s colour on the month: the lowest free one when it was connected, never reassigned.',
      }),
    connectedAt: instantSchema.meta({ description: 'When it was first connected.' }),
  })
  .meta({ id: 'GoogleCalendarConnectionResponseDto' });

/** Where Connect Google Calendar sends the browser. */
export const googleCalendarConnectStartResponseSchema = z
  .object({
    url: z.string().meta({ description: 'Google’s consent page, carrying the single-use state.' }),
    expiresAt: instantSchema,
  })
  .meta({ id: 'GoogleCalendarConnectStartResponseDto' });
