import {
  SESSION_AGENT_REPORT_KINDS,
  SESSION_AGENT_REPORT_PROGRESS_MAX,
  SESSION_AGENT_REPORT_STATES,
} from '@oppenheimer/shared';
import { z } from 'zod';

/**
 * The agent's own word on what it is doing, reported through OSC 7501 (the
 * Program Status Protocol) and carried by its runner (`SessionAgentReport` in
 * `@oppenheimer/shared`). Present only when the agent said it; a state read
 * off the screen has none.
 */
export const sessionAgentReportResponseSchema = z
  .object({
    state: z.enum(SESSION_AGENT_REPORT_STATES).meta({
      description:
        'The agent’s own word. `error` is a turn that ended in an error, which `observed` reads as `done`.',
    }),
    kind: z
      .enum(SESSION_AGENT_REPORT_KINDS)
      .nullable()
      .meta({ description: 'What a blocked agent waits on, when it said.' }),
    progress: z.number().min(0).max(SESSION_AGENT_REPORT_PROGRESS_MAX).nullable().meta({
      description: 'How far along a working or blocked agent says it is; null when it did not say.',
    }),
    message: z.string().nullable().meta({
      description: 'What the agent says, in its own words; null when it said nothing.',
      example: 'approve Bash: pnpm test',
    }),
    title: z
      .string()
      .nullable()
      .meta({ description: 'The title the agent gave its work; null when it gave none.' }),
  })
  .meta({ id: 'SessionAgentReportResponseDto' });
