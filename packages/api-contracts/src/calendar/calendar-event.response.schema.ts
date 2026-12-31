import { calendarDateSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

/** An event as the month view draws it: wall-clock, on one day. */
export const calendarEventResponseSchema = z
  .object({
    id: z.string().meta({
      description:
        'Ours a uuid; Google’s its own id, with the day for an all-day event spanning several.',
    }),
    source: z.enum(['personal', 'google']),
    title: z.string(),
    notes: z.string().meta({ description: 'Empty for Google’s events, which are read-only here.' }),
    date: calendarDateSchema.meta({ example: '2026-10-07' }),
    allDay: z.boolean(),
    startTime: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Local time, `HH:MM`; null for an all-day event.', example: '09:30' }),
    endTime: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Local time, `HH:MM`; null for an all-day event.', example: '10:00' }),
    busy: z.boolean().meta({ description: 'Busy, or free time drawn muted.' }),
    url: z.string().nullable().optional().meta({
      description: 'Where a Google event opens in Google Calendar; null for a personal one.',
    }),
    meetingUrl: z.string().nullable().optional().meta({
      description:
        'Where to join a Google event’s video meeting (Meet, Zoom, Teams, Webex), from its conference or a join link written in its location or description; null when it has none, and for a personal one.',
    }),
  })
  .meta({ id: 'CalendarEventResponseDto' });

/** One page of the workspace’s events between two days, in the order they happen. */
export const calendarEventPageResponseSchema = pageSchema(
  calendarEventResponseSchema,
  listPageMetaSchema,
).meta({ id: 'CalendarEventPageResponseDto' });
