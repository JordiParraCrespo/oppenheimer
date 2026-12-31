import { BOT_COMPUTER_JOB_STATES } from '@oppenheimer/shared/protocol';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const botComputerEntrySchema = z
  .object({
    path: z
      .string()
      .meta({ description: 'Relative to the home, `/`-separated; a folder’s ends in `/`.' }),
    bytes: z.number().meta({ description: 'A file’s size; 0 for a folder.' }),
    modifiedAt: instantSchema,
  })
  .meta({ id: 'BotComputerEntryDto' });

export const botComputerJobSchema = z
  .object({
    id: z.string().meta({ example: 'j0123456789ab' }),
    name: z.string().meta({ description: 'What the bot called it.' }),
    command: z.string().meta({ description: 'The command line it runs, as the bot gave it.' }),
    state: z.enum(BOT_COMPUTER_JOB_STATES),
    startedAt: instantSchema,
    endedAt: instantSchema.nullable().meta({ description: 'When it ended; null while it runs.' }),
    exitCode: z.number().nullable().meta({
      description:
        'The exit code; null while it runs, and when its host has none, as for a lost job.',
    }),
    reason: z
      .string()
      .meta({ description: 'Why it ended the way it did, when the host said; else empty.' }),
  })
  .meta({ id: 'BotComputerJobDto' });

export const botComputerResponseSchema = z
  .object({
    state: z.enum(['listed', 'not_on_host', 'not_laid_out', 'host_offline', 'not_supported']).meta({
      description:
        '`not_on_host`: the bot’s turns do not run on a host. `not_laid_out`: its home is made on its first turn there. `host_offline`, `not_supported` (a runner from before this read): the host could not be asked. Only `listed` carries entries and jobs.',
    }),
    hostId: uuidSchema
      .nullable()
      .meta({ description: 'The home host. Null when the bot has none.' }),
    entries: z.array(botComputerEntrySchema),
    truncated: z
      .boolean()
      .meta({ description: 'More entries than the list carries were left out.' }),
    jobs: z.array(botComputerJobSchema).meta({ description: 'Newest first.' }),
  })
  .meta({ id: 'BotComputerResponseDto' });

export const botComputerFileResponseSchema = z
  .object({
    text: z.string().meta({ description: 'Empty for a file that is not text.' }),
    bytes: z.number().meta({ description: 'The whole file’s size.' }),
    truncated: z
      .boolean()
      .meta({ description: 'The text is a part: the start of a file, the end of a log.' }),
    binary: z.boolean(),
  })
  .meta({ id: 'BotComputerFileResponseDto' });
