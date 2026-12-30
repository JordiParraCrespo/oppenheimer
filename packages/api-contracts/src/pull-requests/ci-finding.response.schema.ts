import {
  CI_FINDING_ACTIONS,
  CI_FINDING_CONFIDENCE,
  CI_FINDING_FLAKE,
  CI_FINDING_RELATIONS,
} from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** What one failing check on the head came to. */
export const ciFindingResponseSchema = z
  .object({
    id: uuidSchema,
    check: z.string().meta({ description: 'The check, as GitHub names it.' }),
    headSha: z.string().meta({ description: 'The head commit it failed on.' }),
    rootCause: z.string().meta({ description: 'Why it failed.' }),
    relation: z.enum(CI_FINDING_RELATIONS).meta({
      description: '`this_change`: the pull request caused it; `unrelated`: it fails without it.',
    }),
    flake: z.enum(CI_FINDING_FLAKE),
    action: z.enum(CI_FINDING_ACTIONS),
    next: z.string().meta({ description: 'The action in words.' }),
    confidence: z.enum(CI_FINDING_CONFIDENCE),
    evidence: z
      .array(z.string())
      .meta({ description: 'What it rests on: log lines, files, runs.' }),
    recordedByBotId: uuidSchema.nullable().meta({
      description: 'The bot that recorded it; null when a person did, or the bot is gone.',
    }),
    updatedAt: instantSchema,
  })
  .meta({ id: 'CiFindingResponseDto' });
