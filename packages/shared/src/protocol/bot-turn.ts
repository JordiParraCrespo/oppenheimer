import { z } from 'zod';
import { CLAUDE_LEVELS } from '../agents/effort-levels.js';
import { BOT_PROVIDER_KEY_MAX } from '../schemas/bot.schema.js';
import { MODEL_ID_MAX } from '../schemas/primitives.js';
import { absoluteUrlSchema } from '../schemas/scalars.js';
import { Duration } from '../time/index.js';
import { wireInstant, wireUuid } from './formats.js';
import { commandIdSchema } from './primitives.js';

/**
 * A bot turn run on the bot's home host: one headless Claude Code run in the
 * bot's own folder (`bots/<home>` under the host's workspaces), its output
 * streamed back line by line, for a bot whose runtime is `host`. Part of
 * `protocolMessageSchema`, which is where every kind is listed.
 *
 * The control plane sends `bot.turn`; the runner answers with
 * `bot.turn.output` while the run lasts and one `bot.turn.ended` at its end,
 * all with the turn's `commandId`, or with `command.failed` when it cannot
 * start (`BOTTURN_001` exec is not `full` on this host, `BOTTURN_002` Claude
 * Code is not installed, `BOTTURN_003` the folder is not usable,
 * `BOTTURN_004` the run could not be started, `BOTTURN_005` the bot already
 * has a turn running here). `bot.turn.stop` ends the run.
 */

/** The longest message a turn carries: the console's limit with the context lines the API adds. */
export const BOT_TURN_MESSAGE_MAX_CHARS = 400_000;

/** The longest system prompt a turn appends to Claude Code's own. */
export const BOT_TURN_SYSTEM_PROMPT_MAX_CHARS = 200_000;

/** The longest `USER.md` a turn carries: what the person wrote about themselves and the facts shared with every bot. */
export const BOT_TURN_USER_FILE_MAX_CHARS = 8_000;

/** The longest document a turn may seed a new home with (`SOUL.md`, `INSTRUCTIONS.md`, `MEMORY.md`). */
export const BOT_TURN_SEED_MAX_CHARS = 100_000;

/** The most output lines one `bot.turn.output` carries. */
export const BOT_TURN_OUTPUT_MAX_LINES = 256;

/** The longest one output line may be: one stream-json event, small enough that a batch of one still fits a link frame once escaped. */
export const BOT_TURN_OUTPUT_LINE_MAX_CHARS = 160_000;

/** How long a turn may run on the host before the runner ends it, in seconds. */
export const BOT_TURN_MAX_SECONDS = Duration.hours(4).toSeconds();

/** The longest name of a bot's own folder. */
const BOT_HOME_SLUG_MAX_CHARS = 64;

/**
 * A bot's own folder's name: lowercase letters, digits and dashes. A function,
 * not one schema: a schema two messages share is emitted as an unnamed
 * definition, which the Go generator would name `Schema0`.
 */
export const botHomeSlug = () =>
  z
    .string()
    .min(1)
    .max(BOT_HOME_SLUG_MAX_CHARS)
    .regex(/^[a-z0-9][a-z0-9-]*$/);

/** The longest path inside a home, relative to it. */
export const BOT_HOME_PATH_MAX_CHARS = 1_024;

/** The longest key or token a run is given, and the longest address of its endpoint. */
const BOT_TURN_CREDENTIAL_MAX_CHARS = BOT_PROVIDER_KEY_MAX;
const BOT_TURN_BASE_URL_MAX_CHARS = 512;

/** The longest bot's name, and the longest id of its workspace, a home is labelled with. */
const BOT_TURN_BOT_NAME_MAX_CHARS = 120;
const BOT_TURN_WORKSPACE_ID_MAX_CHARS = 64;

/** Claude Code's conversation id, a UUID it chose on the turn that started it. */
const conversationIdSchema = wireUuid();

/**
 * Run one turn. `conversation` is the Claude Code conversation to continue
 * (`--resume`), absent for the first turn of a chat. The credential, when
 * given, is put in the run's environment and never written to disk; without
 * one the run uses the host's own Claude Code sign-in.
 *
 * A turn that names `bot` runs in the bot's home: the
 * runner lays the home out, writes `manual` as `AGENTS.md` (with `CLAUDE.md`
 * linked to it) and `userFile` as `USER.md` before the run, puts them back
 * after it, writes each `seed` document only where the home has none yet, and
 * commits what the turn changed as `turn <turnId>`. Without `bot` the folder is
 * a bare one, as runners before the home ran it.
 */
export const botTurnSchema = z.object({
  type: z.literal('bot.turn'),
  commandId: commandIdSchema,
  /** The bot's own folder's name, as `host.exec` names it. */
  home: botHomeSlug(),
  conversation: conversationIdSchema.optional(),
  message: z.string().min(1).max(BOT_TURN_MESSAGE_MAX_CHARS),
  systemPrompt: z.string().max(BOT_TURN_SYSTEM_PROMPT_MAX_CHARS).optional(),
  model: z.string().min(1).max(MODEL_ID_MAX),
  effort: z.enum(CLAUDE_LEVELS).optional(),
  credential: z
    .object({
      apiKey: z.string().min(1).max(BOT_TURN_CREDENTIAL_MAX_CHARS),
      /** An Anthropic-compatible endpoint, for GLM. */
      baseUrl: absoluteUrlSchema.max(BOT_TURN_BASE_URL_MAX_CHARS).optional(),
      /** Sent as a bearer token (`ANTHROPIC_AUTH_TOKEN`), as GLM's endpoint takes it. */
      bearer: z.boolean().optional(),
      /**
       * A Claude subscription's token (`claude setup-token`), sent as
       * `CLAUDE_CODE_OAUTH_TOKEN`; sent only to a runner naming
       * `bot.subscription`, as an older one would send it as an API key.
       */
      subscription: z.boolean().optional(),
    })
    .optional(),
  maxSeconds: z.number().int().min(1).max(BOT_TURN_MAX_SECONDS),
  /** The bot's turn this run is, named in the home's commit. */
  turnId: wireUuid().optional(),
  /** Who the home belongs to, for its `README.md` and `.oppenheimer/meta.json`. */
  bot: z
    .object({
      id: wireUuid(),
      name: z.string().max(BOT_TURN_BOT_NAME_MAX_CHARS),
      workspaceId: z.string().min(1).max(BOT_TURN_WORKSPACE_ID_MAX_CHARS),
    })
    .optional(),
  /** `AGENTS.md`, the bot's manual as the API rendered it for this turn. */
  manual: z.string().max(BOT_TURN_SYSTEM_PROMPT_MAX_CHARS).optional(),
  /** `USER.md`: About you, then the facts shared with every bot. */
  userFile: z.string().max(BOT_TURN_USER_FILE_MAX_CHARS).optional(),
  /** What a new home starts with, from the bot's record; a home that has the file keeps its own. */
  seed: z
    .object({
      soul: z.string().max(BOT_TURN_SEED_MAX_CHARS).optional(),
      instructions: z.string().max(BOT_TURN_SEED_MAX_CHARS).optional(),
      memory: z.string().max(BOT_TURN_SEED_MAX_CHARS).optional(),
    })
    .optional(),
  /**
   * The run is handed the bot's Oppenheimer tools: the runner registers
   * `runner mcp` with Claude Code as the `oppenheimer` server, which lists
   * and calls them through the control plane (`bot.tool.list`,
   * `bot.tool.call`). Sent only to a runner naming `bot.tools`.
   */
  tools: z.boolean().optional(),
  /**
   * The turn answers someone other than the bot's owner (a contact, a
   * group): the runner runs it outside the home, in an empty folder of its
   * own, with none of Claude Code's tools, no MCP server and none of the
   * host's settings, and lays out, commits and backs up nothing. Sent only
   * to a runner naming `bot.guests`; a home's files are never sent with it.
   */
  guest: z.boolean().optional(),
});

export type BotTurnMessage = z.infer<typeof botTurnSchema>;

/**
 * Lines Claude Code printed while the turn runs, in order: each one event of
 * `--output-format stream-json`, as printed. `seq` counts from 0 within a
 * turn, so the control plane can tell a lost batch from a late one.
 */
export const botTurnOutputSchema = z.object({
  type: z.literal('bot.turn.output'),
  commandId: commandIdSchema,
  seq: z.number().int().min(0),
  lines: z
    .array(z.string().max(BOT_TURN_OUTPUT_LINE_MAX_CHARS))
    .min(1)
    .max(BOT_TURN_OUTPUT_MAX_LINES),
});

export type BotTurnOutputMessage = z.infer<typeof botTurnOutputSchema>;

/** The most of a run's error output its end carries. */
const BOT_TURN_STDERR_MAX_CHARS = 8_192;

/**
 * The run ended: on its own (`exitCode`), stopped by `bot.turn.stop`
 * (`stopped`), or past `maxSeconds` (`timedOut`). `stderr` is its last
 * lines, for a run that failed. Sent after the last `bot.turn.output`.
 */
export const botTurnEndedSchema = z.object({
  type: z.literal('bot.turn.ended'),
  commandId: commandIdSchema,
  exitCode: z.number().int().nullable(),
  stopped: z.boolean(),
  timedOut: z.boolean(),
  /** How many `bot.turn.output` messages were sent, so a missing one is seen. */
  outputs: z.number().int().min(0),
  stderr: z.string().max(BOT_TURN_STDERR_MAX_CHARS),
  durationMs: z.number().int().min(0),
});

export type BotTurnEndedMessage = z.infer<typeof botTurnEndedSchema>;

/** End the run: its whole process group. Answered by its `bot.turn.ended`. */
export const botTurnStopSchema = z.object({
  type: z.literal('bot.turn.stop'),
  commandId: commandIdSchema,
});

export type BotTurnStopMessage = z.infer<typeof botTurnStopSchema>;

/** The most bytes of one document a home's backup carries. */
export const BOT_HOME_DOCUMENT_MAX_CHARS = 32_768;

/** The most entries a home's backup lists. */
export const BOT_HOME_BACKUP_ENTRIES_MAX = 2_000;

/** The longest path one of those entries has. */
const BOT_HOME_BACKUP_PATH_MAX_CHARS = 512;

/** The longest message of a home's commit. */
const BOT_HOME_STEP_MAX_CHARS = 120;

/** The longest id of a commit: SHA-256, in hex. */
const BOT_HOME_COMMIT_MAX_CHARS = 64;

/** The documents a home keeps that Settings also edits, by their file in the home. */
export const BOT_HOME_SETTINGS_FILES = ['SOUL.md', 'INSTRUCTIONS.md'] as const;

/**
 * What a home holds after a step the runner committed (a turn, a write from
 * Settings), sent unasked by a runner naming `bot.home.write`: its documents
 * whole, the rest as a listing of paths and sizes. A document over
 * `BOT_HOME_DOCUMENT_MAX_CHARS` is left out, not cut. The control plane keeps
 * the documents as Settings shows them; the home is the source.
 */
export const botHomeBackupSchema = z.object({
  type: z.literal('bot.home.backup'),
  bot: wireUuid().brand<'BotId'>(),
  /** The commit the backup is of, as the home's git names it. */
  commit: z.string().regex(/^[0-9a-f]{7,64}$/),
  /** The commit's message: `turn <id>` or `settings <id>`. */
  step: z.string().min(1).max(BOT_HOME_STEP_MAX_CHARS),
  /** Each document, or null when the home has none fit to send (missing, too long, not text). */
  documents: z.object({
    soul: z.string().max(BOT_HOME_DOCUMENT_MAX_CHARS).nullable(),
    instructions: z.string().max(BOT_HOME_DOCUMENT_MAX_CHARS).nullable(),
    memory: z.string().max(BOT_HOME_DOCUMENT_MAX_CHARS).nullable(),
  }),
  entries: z
    .array(
      z.object({
        path: z.string().min(1).max(BOT_HOME_BACKUP_PATH_MAX_CHARS),
        bytes: z.number().int().min(0),
      }),
    )
    .max(BOT_HOME_BACKUP_ENTRIES_MAX),
});

export type BotHomeBackupMessage = z.infer<typeof botHomeBackupSchema>;

/**
 * Write one of the bot's documents into its home from Settings, as a step of
 * its own: the runner waits for a turn running in that home to end, writes
 * the file, commits it as `settings <step>` and answers `bot.home.written`
 * (then sends the backup). A home not laid out yet is answered
 * `command.failed` with `BOTTURN_006`: its first turn seeds the file from the
 * record instead. A file that no longer holds `base`, what Settings last
 * showed (a turn changed it and its backup has not landed yet), is left as it
 * is and answered `BOTTURN_007`.
 */
export const botHomeWriteSchema = z.object({
  type: z.literal('bot.home.write'),
  commandId: commandIdSchema,
  home: botHomeSlug(),
  /** The bot whose home it is, named in the backup that follows. */
  bot: wireUuid().brand<'BotId'>(),
  file: z.enum(BOT_HOME_SETTINGS_FILES),
  content: z.string().max(BOT_HOME_DOCUMENT_MAX_CHARS),
  /** What the file should hold now; a missing file holds the empty text. */
  base: z.string().max(BOT_HOME_DOCUMENT_MAX_CHARS),
  step: wireUuid(),
});

export type BotHomeWriteMessage = z.infer<typeof botHomeWriteSchema>;

/** The write is on disk; `commit` is empty when the file already held it. */
export const botHomeWrittenSchema = z.object({
  type: z.literal('bot.home.written'),
  commandId: commandIdSchema,
  commit: z.string().max(BOT_HOME_COMMIT_MAX_CHARS),
});

export type BotHomeWrittenMessage = z.infer<typeof botHomeWrittenSchema>;

/** The most entries `bot.computer.view` lists, depth first by path. */
export const BOT_COMPUTER_ENTRIES_MAX = 2_000;

/** The longest name, command and reason for its end that a job is reported with. */
export const BOT_JOB_NAME_MAX_CHARS = 64;
export const BOT_JOB_COMMAND_MAX_CHARS = 1_000;
export const BOT_JOB_REASON_MAX_CHARS = 500;

/** The most jobs it lists, newest first. */
export const BOT_COMPUTER_JOBS_MAX = 50;

/** The most of a file `bot.computer.file` carries (its start), or of a job's log (its end). */
export const BOT_COMPUTER_FILE_MAX_CHARS = 64_000;

/**
 * What the Computer tab shows of a bot's home: its files and folders (but
 * its `.noindex` folders and hidden ones) and its jobs.
 * Answered `bot.computer.view` by a runner naming `bot.computer`; a home not
 * laid out yet is answered with `laidOut: false` and nothing else.
 */
export const botComputerLookSchema = z.object({
  type: z.literal('bot.computer.look'),
  commandId: commandIdSchema,
  home: botHomeSlug(),
});

export type BotComputerLookMessage = z.infer<typeof botComputerLookSchema>;

export const BOT_COMPUTER_JOB_STATES = [
  'running',
  'succeeded',
  'failed',
  'cancelled',
  'timed_out',
  'lost',
] as const;

export const botComputerViewSchema = z.object({
  type: z.literal('bot.computer.view'),
  commandId: commandIdSchema,
  laidOut: z.boolean(),
  entries: z
    .array(
      z.object({
        /** Relative to the home, `/`-separated; a folder's ends in `/`. */
        path: z.string().min(1).max(BOT_HOME_PATH_MAX_CHARS),
        bytes: z.number().int().min(0),
        modifiedAt: wireInstant(),
      }),
    )
    .max(BOT_COMPUTER_ENTRIES_MAX),
  /** More entries than the list carries were left out. */
  truncated: z.boolean(),
  jobs: z
    .array(
      z.object({
        id: z.string().regex(/^j[0-9a-f]{12}$/),
        name: z.string().min(1).max(BOT_JOB_NAME_MAX_CHARS),
        command: z.string().max(BOT_JOB_COMMAND_MAX_CHARS),
        state: z.enum(BOT_COMPUTER_JOB_STATES),
        startedAt: wireInstant(),
        endedAt: wireInstant().nullable(),
        exitCode: z.number().int().nullable(),
        reason: z.string().max(BOT_JOB_REASON_MAX_CHARS),
      }),
    )
    .max(BOT_COMPUTER_JOBS_MAX),
});

export type BotComputerViewMessage = z.infer<typeof botComputerViewSchema>;

/**
 * One file of the home, from its start, or one job's log, from its end:
 * exactly one of `path` and `job`. A path that leaves the home (`..`, a link
 * pointing out) is refused, as is a folder.
 */
export const botComputerReadSchema = z
  .object({
    type: z.literal('bot.computer.read'),
    commandId: commandIdSchema,
    home: botHomeSlug(),
    path: z.string().min(1).max(BOT_HOME_PATH_MAX_CHARS).optional(),
    job: z
      .string()
      .regex(/^j[0-9a-f]{12}$/)
      .optional(),
  })
  .refine((m) => (m.path === undefined) !== (m.job === undefined));

export type BotComputerReadMessage = z.infer<typeof botComputerReadSchema>;

export const botComputerFileSchema = z.object({
  type: z.literal('bot.computer.file'),
  commandId: commandIdSchema,
  /** Empty for a file that is not text. */
  text: z.string().max(BOT_COMPUTER_FILE_MAX_CHARS),
  bytes: z.number().int().min(0),
  /** The text is a part: the start of a file, the end of a log. */
  truncated: z.boolean(),
  binary: z.boolean(),
});

export type BotComputerFileMessage = z.infer<typeof botComputerFileSchema>;

/** Where a bot's job ended up. */
export const BOT_JOB_STATES = ['succeeded', 'failed', 'cancelled', 'timed_out', 'lost'] as const;

/** The most of a job's log its end carries, from the end. */
export const BOT_JOB_LOG_TAIL_MAX_CHARS = 4_096;

/** The most paths a job's end names as published, and the longest of them. */
const BOT_JOB_PUBLISHED_MAX = 20;
const BOT_JOB_PUBLISHED_PATH_MAX_CHARS = 512;

/**
 * A bot's job ended (`opp job start`), sent unasked by a runner
 * naming `bot.job`, again after each reconnect until it was sent once. The
 * control plane wakes the bot in the conversation of the turn that started
 * it; a second delivery of the same job queues nothing.
 */
export const botJobEndedSchema = z.object({
  type: z.literal('bot.job.ended'),
  bot: wireUuid().brand<'BotId'>(),
  /** The turn that started it, or null for one started outside a turn. */
  turn: wireUuid().nullable(),
  job: z.object({
    id: z.string().regex(/^j[0-9a-f]{12}$/),
    name: z.string().min(1).max(BOT_JOB_NAME_MAX_CHARS),
    command: z.string().max(BOT_JOB_COMMAND_MAX_CHARS),
    state: z.enum(BOT_JOB_STATES),
    /** Null when it never exited on its own (lost, ended for its time). */
    exitCode: z.number().int().nullable(),
    durationMs: z.number().int().min(0),
    /** Why it ended other than by its own exit; empty when it did. */
    reason: z.string().max(BOT_JOB_REASON_MAX_CHARS),
    /** The paths moved into place, relative to the home. */
    published: z
      .array(z.string().min(1).max(BOT_JOB_PUBLISHED_PATH_MAX_CHARS))
      .max(BOT_JOB_PUBLISHED_MAX),
    logTail: z.string().max(BOT_JOB_LOG_TAIL_MAX_CHARS),
  }),
});

export type BotJobEndedMessage = z.infer<typeof botJobEndedSchema>;

/** The most tools a turn lists. */
export const BOT_TOOLS_MAX = 400;

/** The longest name of one tool. */
export const BOT_TOOL_NAME_MAX_CHARS = 64;

/** The longest description of one tool. */
export const BOT_TOOL_DESCRIPTION_MAX_CHARS = 16_000;

/** The longest JSON a tool's input schema, or a call's arguments, is sent as. */
export const BOT_TOOL_JSON_MAX_CHARS = 64_000;

/** The shortest a tool's input schema is sent as: an object with nothing in it. */
const BOT_TOOL_SCHEMA_MIN_CHARS = '{}'.length;

/** The longest id Claude Code gives a tool use. */
const BOT_TOOL_USE_ID_MAX_CHARS = 128;

/**
 * The largest home a host keeps in Oppenheimer for moving it: its git as one
 * bundle (`git bundle create --all`), uploaded after each commit
 * (`PUT /hosts/self/bots/{botId}/home`) and restored by the next home host
 * that has none. Under the 8 MB a proxy in front of the API may take; a home
 * past it is not kept, and the last one that fit stays.
 */
export const BOT_HOME_BUNDLE_MAX_BYTES = 7 * 1024 * 1024;

/** The longest text a tool's result carries; the API cuts a longer one to fit. */
export const BOT_TOOL_RESULT_MAX_CHARS = 200_000;

/** The most images a tool's result carries (a screenshot). */
export const BOT_TOOL_RESULT_IMAGES_MAX = 4;

/** The longest base64 image a tool's result carries. */
export const BOT_TOOL_RESULT_IMAGE_MAX_CHARS = 300_000;

/** The longest media type of such an image. */
const BOT_TOOL_RESULT_IMAGE_TYPE_MAX_CHARS = 64;

/**
 * The tools of the running turn `commandId`, asked by the runner when
 * Claude Code starts `runner mcp` for it. Answered `bot.tool.listed`, or
 * `bot.tool.result` with `isError` when the turn is not one the control
 * plane is running.
 */
export const botToolListSchema = z.object({
  type: z.literal('bot.tool.list'),
  commandId: commandIdSchema,
  requestId: wireUuid(),
});

export type BotToolListMessage = z.infer<typeof botToolListSchema>;

/** The turn's tools, as its MCP server lists them. */
export const botToolListedSchema = z.object({
  type: z.literal('bot.tool.listed'),
  commandId: commandIdSchema,
  requestId: wireUuid(),
  tools: z
    .array(
      z.object({
        name: z
          .string()
          .min(1)
          .max(BOT_TOOL_NAME_MAX_CHARS)
          .regex(/^[a-z][a-z0-9_]*$/),
        description: z.string().max(BOT_TOOL_DESCRIPTION_MAX_CHARS),
        /** The input's JSON Schema, as JSON text. */
        inputSchema: z.string().min(BOT_TOOL_SCHEMA_MIN_CHARS).max(BOT_TOOL_JSON_MAX_CHARS),
        /** It only reads, so calls to it may run side by side. */
        readOnly: z.boolean().optional(),
        /** Loaded up front rather than behind the tool search. */
        alwaysLoad: z.boolean().optional(),
      }),
    )
    .max(BOT_TOOLS_MAX),
});

export type BotToolListedMessage = z.infer<typeof botToolListedSchema>;

/**
 * Claude Code called one of the turn's tools. Runs in the control plane, as
 * the turn's tools always have, and is answered `bot.tool.result`.
 */
export const botToolCallSchema = z.object({
  type: z.literal('bot.tool.call'),
  commandId: commandIdSchema,
  requestId: wireUuid(),
  name: z.string().min(1).max(BOT_TOOL_NAME_MAX_CHARS),
  /** The call's input, as JSON text of an object. */
  arguments: z.string().max(BOT_TOOL_JSON_MAX_CHARS),
  /** Claude Code's id for the tool use, so the chat ties the call's data to its step. */
  toolUseId: z.string().max(BOT_TOOL_USE_ID_MAX_CHARS).optional(),
});

export type BotToolCallMessage = z.infer<typeof botToolCallSchema>;

/** What a tool answered, as the model reads it. */
export const botToolResultSchema = z.object({
  type: z.literal('bot.tool.result'),
  commandId: commandIdSchema,
  requestId: wireUuid(),
  text: z.string().max(BOT_TOOL_RESULT_MAX_CHARS),
  images: z
    .array(
      z.object({
        data: z.string().max(BOT_TOOL_RESULT_IMAGE_MAX_CHARS),
        mimeType: z.string().min(1).max(BOT_TOOL_RESULT_IMAGE_TYPE_MAX_CHARS),
      }),
    )
    .max(BOT_TOOL_RESULT_IMAGES_MAX)
    .optional(),
  isError: z.boolean(),
});

export type BotToolResultMessage = z.infer<typeof botToolResultSchema>;
