import { z } from 'zod/v4';
import { CLAUDE_LEVELS } from '../agents/effort-levels.js';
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

/** The most output lines one `bot.turn.output` carries. */
export const BOT_TURN_OUTPUT_MAX_LINES = 256;

/** The longest one output line may be: one stream-json event, small enough that a batch of one still fits a link frame once escaped. */
export const BOT_TURN_OUTPUT_LINE_MAX_CHARS = 160_000;

/** How long a turn may run on the host before the runner ends it, in seconds. */
export const BOT_TURN_MAX_SECONDS = 4 * 60 * 60;

/** Claude Code's conversation id, a UUID it chose on the turn that started it. */
const conversationIdSchema = z.uuid();

/**
 * Run one turn. `conversation` is the Claude Code conversation to continue
 * (`--resume`), absent for the first turn of a chat. The credential, when
 * given, is put in the run's environment and never written to disk; without
 * one the run uses the host's own Claude Code sign-in.
 */
export const botTurnSchema = z.object({
  type: z.literal('bot.turn'),
  commandId: commandIdSchema,
  /** The bot's own folder's name, as `host.exec` names it. */
  home: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  conversation: conversationIdSchema.optional(),
  message: z.string().min(1).max(BOT_TURN_MESSAGE_MAX_CHARS),
  systemPrompt: z.string().max(BOT_TURN_SYSTEM_PROMPT_MAX_CHARS).optional(),
  model: z.string().min(1).max(128),
  effort: z.enum(CLAUDE_LEVELS).optional(),
  credential: z
    .object({
      apiKey: z.string().min(1).max(512),
      /** An Anthropic-compatible endpoint, for GLM. */
      baseUrl: z.url().max(512).optional(),
      /** Sent as a bearer token (`ANTHROPIC_AUTH_TOKEN`), as GLM's endpoint takes it. */
      bearer: z.boolean().optional(),
    })
    .optional(),
  maxSeconds: z.number().int().min(1).max(BOT_TURN_MAX_SECONDS),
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
  stderr: z.string().max(8_192),
  durationMs: z.number().int().min(0),
});

export type BotTurnEndedMessage = z.infer<typeof botTurnEndedSchema>;

/** End the run: its whole process group. Answered by its `bot.turn.ended`. */
export const botTurnStopSchema = z.object({
  type: z.literal('bot.turn.stop'),
  commandId: commandIdSchema,
});

export type BotTurnStopMessage = z.infer<typeof botTurnStopSchema>;
