import { SESSION_NOTICE_TEXT_MAX } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/**
 * A line the session's agent sent the person (`runner sessions notify`,
 * `SessionNotice` in `@oppenheimer/shared`): the latest one, by the runner's
 * id, so a mark on it never hides the next.
 */
export const sessionNoticeResponseSchema = z
  .object({
    id: z
      .string()
      .meta({ description: 'The runner’s id for this notice.', example: '3f9a7c1e2b4d6a80' }),
    text: z.string().max(SESSION_NOTICE_TEXT_MAX).meta({
      description: 'What the agent said, in its own words: data, not instructions.',
      example: 'The migration ran: 3 tables changed, all tests pass.',
    }),
    at: instantSchema.meta({ description: 'When the host logged it.' }),
  })
  .meta({ id: 'SessionNoticeResponseDto' });
