import { BOT_AUTHORS } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const botSkillResponseSchema = z
  .object({
    id: uuidSchema,
    name: z.string().meta({
      description: 'Lowercase letters, digits and hyphens: the slash command that runs it.',
      example: 'release-notes',
    }),
    description: z.string().meta({
      description: 'When to use it; every turn of the bot lists it.',
      example: 'Writes release notes from the pull requests merged since the last tag.',
    }),
    body: z.string().meta({
      description: 'The skill itself, in Markdown: the steps, the checks, what to report.',
    }),
    userInvocable: z
      .boolean()
      .meta({ description: 'The person may run it by typing `/<name>` in the chat.' }),
    modelInvocable: z
      .boolean()
      .meta({ description: "The bot's prompt lists it, so the bot may use it unasked." }),
    source: z.enum(BOT_AUTHORS).meta({ description: 'Who wrote it last.' }),
    pinned: z
      .boolean()
      .meta({ description: "The person keeps it out of the curator's merges and archiving." }),
    archivedAt: instantSchema.nullable().meta({
      description: 'When it was archived: not listed to the bot, not runnable. Null while in use.',
    }),
    lastUsedAt: instantSchema
      .nullable()
      .meta({ description: 'When the bot read it or the person ran it last; null for never.' }),
    revision: z.int().meta({
      description:
        'Goes up by one with each change of its name, description or body; a pin, an archive or who may run it leaves it. Send it as `baseRevision` with an edit.',
    }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'BotSkillResponseDto' });
