import {
  BOT_APPROVAL_DECISIONS,
  BOT_APPROVAL_REACHES,
  BOT_APPROVAL_STATUSES,
} from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { botListPageMetaSchema } from './bot-list-page-meta.response.schema.js';
import { botStepCauseResponseSchema } from './bot-message.response.schema.js';

/** A Needs input card: one call of an asking tool, waiting for the owner or decided. */
export const botApprovalResponseSchema = z
  .object({
    id: uuidSchema,
    turnId: uuidSchema.meta({ description: 'The turn whose tool call asked.' }),
    tool: z.string().meta({ description: 'The tool, as the bot knows it (`sessions_start`).' }),
    input: z
      .record(z.string(), z.unknown())
      .meta({ description: 'The call exactly as it will run on a yes.' }),
    summary: z.string().meta({ description: 'What will happen, in words.' }),
    status: z.enum(BOT_APPROVAL_STATUSES),
    result: z.string().nullable().meta({
      description: 'What the call answered when it ran on a yes; null before, and for a no.',
    }),
    note: z
      .string()
      .nullable()
      .meta({ description: 'What the person added to a no; null when they added nothing.' }),
    subjectKind: z.string().nullable().meta({
      description: 'What kind of thing the call acts on (`repository`, `session`); null when none.',
    }),
    subjectLabel: z.string().nullable().meta({
      description:
        'The thing the call acts on, by name: what "Always allow for …" covers. Null for a call on nothing in particular.',
    }),
    sharesOutside: z.boolean().meta({ description: 'The call sends data out of Oppenheimer.' }),
    reviewNote: z.string().nullable().meta({
      description:
        'Why the card is up: a rule that paused it, what Auto left to the owner, a check that could not be made, or what a host refused. Null when the call alone says it.',
    }),
    reviewCause: botStepCauseResponseSchema.nullable().meta({
      description: 'The same as a code; null when `reviewNote` is, and on older cards.',
    }),
    reaches: z
      .array(z.enum(BOT_APPROVAL_REACHES))
      .meta({ description: 'How far a yes may reach: this call, its subject, the tool.' }),
    availableDecisions: z.array(z.enum(BOT_APPROVAL_DECISIONS)).meta({
      description:
        'What the card offers, in the order to show it, chosen for this call: `approve`; `approve_for_subject` and `approve_always` where a yes may stand; `deny`, which the bot is told and carries on from; `stop`, which ends the turn and gives the bot none back. The decision endpoint accepts only these.',
    }),
    reach: z
      .enum(BOT_APPROVAL_REACHES)
      .nullable()
      .meta({ description: 'How far the yes went; null until there is one.' }),
    decidedByUserId: uuidSchema.nullable().meta({
      description: 'Who answered; null while it waits, and when it expired with nobody deciding.',
    }),
    decidedAt: instantSchema
      .nullable()
      .meta({ description: 'When it was answered or expired; null while it waits.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'BotApprovalResponseDto' });

/** One page of a bot's approvals, newest first. */
export const botApprovalPageResponseSchema = pageSchema(
  botApprovalResponseSchema,
  botListPageMetaSchema,
).meta({ id: 'BotApprovalPageResponseDto' });
