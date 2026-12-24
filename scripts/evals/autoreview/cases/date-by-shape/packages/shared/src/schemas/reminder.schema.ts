import { z } from 'zod';

const localDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const localTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** A reminder that fires once, on a day and at a time in the person's own zone. */
export const createReminderSchema = z.object({
  text: z.string().trim().min(1).max(500),
  date: localDateSchema,
  time: localTimeSchema,
});

export type CreateReminderInput = z.infer<typeof createReminderSchema>;

/** The day and time a reminder fires, as UTC milliseconds before its zone is applied. */
export function reminderWallClock({ date, time }: CreateReminderInput): number {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return Date.UTC(year, month - 1, day, hour, minute);
}
