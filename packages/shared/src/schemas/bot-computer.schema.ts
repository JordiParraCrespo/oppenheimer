import { z } from 'zod';
import { BOT_COMPUTER_JOB_STATES, BOT_HOME_PATH_MAX_CHARS } from '../protocol/bot-turn.js';
import { offsetInstantSchema, uuidSchema } from './scalars.js';

/**
 * A bot's Computer tab (`GET /bots/{id}/computer`): what the bot keeps in its
 * home on its host and the jobs it started there, read off the host now.
 * Nothing is stored: each read asks the home host's runner.
 */

/** One file or folder of the home; a folder's path ends in `/`. */
export const botComputerEntryResponseSchema = z.object({
  path: z.string(),
  bytes: z.number().int().min(0),
  modifiedAt: offsetInstantSchema,
});

export type BotComputerEntryResponse = z.infer<typeof botComputerEntryResponseSchema>;

export const botComputerJobStateSchema = z.enum(BOT_COMPUTER_JOB_STATES);

export type BotComputerJobState = z.infer<typeof botComputerJobStateSchema>;

/** One job the bot started in its home, newest first. */
export const botComputerJobResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  command: z.string(),
  state: botComputerJobStateSchema,
  startedAt: offsetInstantSchema,
  endedAt: offsetInstantSchema.nullable(),
  exitCode: z.number().int().nullable(),
  /** Why it ended the way it did, when the host said. */
  reason: z.string(),
});

export type BotComputerJobResponse = z.infer<typeof botComputerJobResponseSchema>;

/**
 * Whether there is anything to show: `not_on_host`, the bot's turns do not
 * run on a host of yours; `not_laid_out`, its home is made on its first turn
 * there; `host_offline` and `not_supported` (a runner from before the tab),
 * the host could not be asked. Only `listed` carries entries and jobs.
 */
export const botComputerStateSchema = z.enum([
  'listed',
  'not_on_host',
  'not_laid_out',
  'host_offline',
  'not_supported',
]);

export type BotComputerState = z.infer<typeof botComputerStateSchema>;

/** `GET /bots/{id}/computer`. */
export const botComputerResponseSchema = z.object({
  state: botComputerStateSchema,
  /** The home host's id, when the bot has one. */
  hostId: uuidSchema.nullable(),
  entries: z.array(botComputerEntryResponseSchema),
  /** More entries than the list carries were left out. */
  truncated: z.boolean(),
  jobs: z.array(botComputerJobResponseSchema),
});

export type BotComputerResponse = z.infer<typeof botComputerResponseSchema>;

/** `GET /bots/{id}/computer/file?path=`: a path of the home, `/`-separated. */
export const findBotComputerFileQuerySchema = z.object({
  path: z.string().min(1).max(BOT_HOME_PATH_MAX_CHARS),
});

export type FindBotComputerFileQueryDto = z.infer<typeof findBotComputerFileQuerySchema>;

/** A file of the home, from its start, or a job's log, from its end. */
export const botComputerFileResponseSchema = z.object({
  /** Empty for a file that is not text. */
  text: z.string(),
  bytes: z.number().int().min(0),
  /** The text is a part: the start of a file, the end of a log. */
  truncated: z.boolean(),
  binary: z.boolean(),
});

export type BotComputerFileResponse = z.infer<typeof botComputerFileResponseSchema>;
