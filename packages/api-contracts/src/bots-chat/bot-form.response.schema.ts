import { BOT_FORM_FIELD_KINDS, BOT_FORM_STATUSES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One field of a form. `min`, `max` and `options` are null on the kinds that have none. */
export const botFormFieldResponseSchema = z
  .object({
    id: z.string().meta({ description: 'What the bot reads the value by.' }),
    kind: z.enum(BOT_FORM_FIELD_KINDS),
    label: z.string(),
    placeholder: z
      .string()
      .nullable()
      .meta({ description: 'An example shown in the empty field; null when the bot gave none.' }),
    required: z.boolean().meta({ description: 'The form cannot be sent without it.' }),
    default: z.union([z.string(), z.number()]).nullable().meta({
      description:
        'What the field starts with: a number for a `number`, words otherwise. Null when it starts empty.',
    }),
    min: z.number().nullable().meta({
      description: 'A `number`’s smallest value; null for no limit, and on the other kinds.',
    }),
    max: z.number().nullable().meta({
      description: 'A `number`’s largest value; null for no limit, and on the other kinds.',
    }),
    options: z
      .array(z.string())
      .nullable()
      .meta({ description: 'A `select`’s options; null on the other kinds.' }),
  })
  .meta({ id: 'BotFormFieldResponseDto' });

/** A form a bot asked its owner to fill (`ask_form`). */
export const botFormResponseSchema = z
  .object({
    id: uuidSchema,
    turnId: uuidSchema.meta({ description: 'The turn whose call asked.' }),
    title: z.string().meta({ description: 'What the form is for: its line in the chat.' }),
    description: z
      .string()
      .nullable()
      .meta({ description: 'What the bot says under the title; null when it said nothing.' }),
    submitLabel: z
      .string()
      .nullable()
      .meta({ description: 'The button’s word; null for the default.' }),
    fields: z.array(botFormFieldResponseSchema),
    status: z.enum(BOT_FORM_STATUSES),
    values: z
      .record(z.string(), z.union([z.string(), z.number()]).nullable())
      .nullable()
      .meta({ description: 'A value per field id, once submitted; null for a field left blank.' }),
    note: z
      .string()
      .nullable()
      .meta({ description: 'What the person added to a dismissal; null when they added nothing.' }),
    decidedAt: instantSchema
      .nullable()
      .meta({ description: 'When it was submitted, dismissed or expired; null while it waits.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'BotFormResponseDto' });

/** `GET /bots/:id/form`: the form that waits, if one does. */
export const botPendingFormResponseSchema = z
  .object({
    form: botFormResponseSchema.nullable().meta({ description: 'Null when no form waits.' }),
  })
  .meta({ id: 'BotPendingFormResponseDto' });
