import { PROTOCOL_MAX_EVENT_PAYLOAD_BYTES } from '@oppenheimer/shared/protocol';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One entry of a session's append-only log. */
export const sessionEventResponseSchema = z
  .object({
    id: uuidSchema,
    sessionId: uuidSchema,
    seq: z.number().meta({
      description:
        'Dense and monotonic per session. Assigned by the control plane, never on the wire.',
      example: 4,
    }),
    source: z.enum(['runner', 'api']).meta({ description: 'Who wrote the entry.' }),
    kind: z.string().meta({
      description:
        'What happened. Free-form on purpose: a runner newer than this control plane may log a kind it has never heard of, and the log keeps it.',
      example: 'session.started',
    }),
    payload: z.unknown().meta({
      type: 'object',
      description: `At most ${PROTOCOL_MAX_EVENT_PAYLOAD_BYTES / 1024} KB, and never pane text: PTY bytes go to the browser and the runner’s ring buffer, never to Postgres.`,
    }),
    occurredAt: instantSchema.meta({ description: 'The writer’s clock.' }),
    recordedAt: instantSchema.meta({ description: 'Ours.' }),
  })
  .meta({ id: 'SessionEventResponseDto' });

/** A page of the log, as a cursor rather than a page number. */
export const sessionEventPageResponseSchema = z
  .object({
    data: z.array(sessionEventResponseSchema),
    nextSeq: z.number().nullable().meta({
      description: 'Pass as `afterSeq` to read on, or null at the end of the log.',
      example: 24,
    }),
  })
  .meta({ id: 'SessionEventPageResponseDto' });
