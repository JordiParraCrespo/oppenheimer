import { BOT_QUESTION_STATUSES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One option of a question. */
export const botQuestionOptionResponseSchema = z
  .object({
    label: z.string(),
    description: z
      .string()
      .nullable()
      .meta({ description: 'What picking it means; null when the bot did not say.' }),
  })
  .meta({ id: 'BotQuestionOptionResponseDto' });

/** One question of a card, the shape of Claude Code's `AskUserQuestion`. */
export const botQuestionItemResponseSchema = z
  .object({
    header: z
      .string()
      .nullable()
      .meta({ description: 'A tag over it ("Repo"); null when the bot gave none.' }),
    question: z.string(),
    multiSelect: z.boolean().meta({ description: 'Several options may be picked.' }),
    options: z.array(botQuestionOptionResponseSchema),
  })
  .meta({ id: 'BotQuestionItemResponseDto' });

/** One question's answer: the options picked, by index, and the person's own words. */
export const botQuestionAnswerResponseSchema = z
  .object({
    picks: z.array(z.number()),
    other: z.string().nullable().meta({
      description:
        'What the person wrote instead of, or beside, the options; null when they wrote nothing.',
    }),
  })
  .meta({ id: 'BotQuestionAnswerResponseDto' });

/** A card of questions a bot put to its owner (`ask_user`). */
export const botQuestionResponseSchema = z
  .object({
    id: uuidSchema,
    turnId: uuidSchema.meta({ description: 'The turn whose call asked.' }),
    questions: z.array(botQuestionItemResponseSchema),
    summary: z
      .string()
      .meta({ description: 'The card’s line: the first question, and how many follow.' }),
    status: z.enum(BOT_QUESTION_STATUSES),
    answers: z
      .array(botQuestionAnswerResponseSchema)
      .nullable()
      .meta({ description: 'One per question, once answered.' }),
    note: z
      .string()
      .nullable()
      .meta({ description: 'What the person added to a dismissal; null when they added nothing.' }),
    decidedAt: instantSchema
      .nullable()
      .meta({ description: 'When it was answered, dismissed or expired; null while it waits.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'BotQuestionResponseDto' });

/** `GET /bots/:id/question`: the card that waits, if one does. */
export const botPendingQuestionResponseSchema = z
  .object({
    question: botQuestionResponseSchema
      .nullable()
      .meta({ description: 'Null when no question waits.' }),
  })
  .meta({ id: 'BotPendingQuestionResponseDto' });
