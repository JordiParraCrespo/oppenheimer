import { AUTOMATION_SKIP_REASONS } from '@oppenheimer/shared/automations';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

const RECEIVED_STATUSES = ['queued', 'skipped', 'duplicate'] as const;

/** A routine's webhook as its Routines tab shows it: never the URL or the secret, which are shown once. */
export const routineWebhookResponseSchema = z
  .object({
    tokenPrefix: z
      .string()
      .meta({ description: 'The start of the URL’s token.', example: 'owh_ab12cd' }),
    signed: z.boolean().meta({ description: 'Whether a request must carry a signature.' }),
    issuedAt: instantSchema.meta({ description: 'When the current URL was issued.' }),
    lastReceivedAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'When a request last reached the current URL; null until one has.' }),
  })
  .meta({ id: 'RoutineWebhookResponseDto' });

/** A URL just issued: the only time its token and signing secret are answered. */
export const issuedRoutineWebhookResponseSchema = routineWebhookResponseSchema
  .extend({
    url: z.string().meta({ example: 'https://api.example.com/api/v1/routine-webhooks/owh_…' }),
    signingSecret: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'The signing secret, when one was asked for. Not shown again.' }),
  })
  .meta({ id: 'IssuedRoutineWebhookResponseDto' });

/** What a POST to a routine's webhook made: a run, answered before the bot starts. */
export const routineWebhookReceivedResponseSchema = z
  .object({
    runId: uuidSchema,
    status: z.enum(RECEIVED_STATUSES).meta({
      description:
        '`queued`: the bot will run. `skipped`: an hourly cap turned it away, recorded on the run. `duplicate`: an earlier POST with this `Idempotency-Key` made the run.',
    }),
    skipReason: z
      .enum(AUTOMATION_SKIP_REASONS)
      .nullable()
      .optional()
      .meta({ description: 'Why it was skipped; null when `status` is not `skipped`.' }),
  })
  .meta({ id: 'RoutineWebhookReceivedResponseDto' });
