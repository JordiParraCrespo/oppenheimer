import {
  type BotEngineEvent,
  type BotEngineFailure,
  LOOP_GUARD_DATA_KEY,
} from '@oppenheimer/backend-agents';
import { AppError, Duration } from '@oppenheimer/backend-core';
import {
  BOT_PROVIDER_CATALOG,
  BOT_TURN_IDLE_LIMIT_MS,
  type BotAttachment,
  type BotTurnEndedStatus,
  type BotTurnFailure,
} from '@oppenheimer/shared';
import { BotErrors } from '../../../bots/domain/bots.errors';
import {
  ALLOWED_BY_DATA_KEY,
  BOT_ALLOWED_BY_MAX,
} from '../../domain/approvals/bot-approval.policy';
import { QUIET_DATA_KEY, QuietTurn } from '../../domain/follow-ups/bot-routine.policy';
import { MAIL_DRAFT_DATA_KEY, toMailDraft } from '../../domain/messages/bot-mail-draft.policy';
import {
  BOT_TOOL_OUTPUT_MAX,
  BotMessageEntity,
  type BotToolStep,
} from '../../domain/messages/bot-message.entity';
import { isStepSessionId } from '../../domain/messages/bot-message-step.policy';
import { SHOWN_IMAGES_DATA_KEY, toShownImages } from '../../domain/messages/bot-shown-image.policy';
import { causeOf } from '../../domain/messages/bot-step-cause.policy';
import {
  erredBecause,
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../domain/messages/bot-step-outcome.policy';
import { toVisual, VISUAL_DATA_KEY } from '../../domain/messages/bot-visual.policy';
import { withoutSkillNudge } from '../../domain/skills/bot-skill-learning.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { startOf } from '../../domain/tools/bot-tool-text.policy';
import {
  type BotRateLimit,
  laterLimit,
  RATE_LIMIT_DATA_KEY,
  rateLimitOfData,
} from '../../domain/turns/bot-rate-limit.policy';
import { SUBAGENT_DATA_KEY, toSubagentRuns } from '../../domain/turns/bot-subagent.policy';
import {
  BOT_TURN_LOOP_REFUSALS,
  BOT_TURN_NO_PROGRESS_CALLS,
  type BotTurnContext,
  type BotTurnEntity,
  type BotTurnPlanLimits,
  type EngineEndReason,
} from '../../domain/turns/bot-turn.entity';
import type { BotStreamNudge } from '../../infrastructure/bot-stream.port';
import type { TurnInterruption } from './turn-cancel-watch.factory';

/** What one engine event asks the runner to do. */
export type TranscriptWrite =
  | { kind: 'insert'; message: BotMessageEntity }
  /** A line's steps; `callId` when the write is that call's end, which alone can fail it. */
  | { kind: 'steps'; message: BotMessageEntity; callId?: string }
  /** A delta of the turn's `block`th block of text, passed on and kept until the block is stored. */
  | { kind: 'text'; block: number; text: string }
  /** The block being written ended (stored, or only whitespace): what was kept of it goes. */
  | { kind: 'settled' }
  /** A message the person steered in, put after the call whose result carried it to the model. */
  | { kind: 'steer'; messageId: string; position: number }
  /** The turn ended quiet: the words it stored before it said so go (`QuietTurn`). */
  | { kind: 'unsay'; messageIds: string[] }
  /** The engine waits to try a refused call again; passed on, never stored. */
  | { kind: 'retrying'; reason: 'rate_limit' | 'unavailable' };

/** How the engine said the turn ended, and what it cost. */
export interface TranscriptOutcome {
  reason: EngineEndReason;
  error: string | null;
  /** What kind of failure the engine said it was; null unless it failed. */
  failure: BotEngineFailure | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** What the context held at the last answer that reported it. */
  context: BotTurnContext | null;
  /** A subscription's windows as its last answer said them. */
  planLimits: BotTurnPlanLimits | null;
  /**
   * The latest moment a system asked us to wait until: one its tools called,
   * or the model provider that refused the turn for a limit
   * (`providerResetOf`); null when none did.
   */
  limited: BotRateLimit | null;
}

/**
 * When the model provider that refused a turn for a limit may be called
 * again: the time it named with its refusal, or, for a spent plan, when the
 * spent window (at 100%) resets; null when it said neither, which only the
 * person can wait out.
 */
export function providerResetOf(
  done: Extract<BotEngineEvent, { type: 'done' }>,
  planLimits: BotTurnPlanLimits | null,
): Date | null {
  if (done.reason !== 'failed') return null;
  if (done.rateLimit?.resetAt) return done.rateLimit.resetAt;
  if (done.failure !== 'usage_limit' && done.failure !== 'rate_limit') return null;
  const spent = [planLimits?.fiveHour, planLimits?.sevenDay].filter(
    (window) => window && window.usedPercent >= 100 && window.resetsAt,
  );
  const resets = spent.map((window) => window?.resetsAt?.getTime() ?? 0);
  return resets.length > 0 ? new Date(Math.max(...resets)) : null;
}

/**
 * Turns a turn's engine events into the chat's messages:
 * each finished block of text is a message, and each run of tool calls
 * between two of them is one activity line whose steps fill in as the calls
 * finish. The images a `show_image` call stored are a message of the bot's
 * of their own, after the line, which the next call does not join. Text as
 * it streams is passed on with the number of blocks stored before it, and
 * kept until its block ends, so a chat that connects mid-block reads it
 * whole. Your message is position 0, so the bot's start at 1. A message
 * you steered in while it worked takes the next position once the call
 * that delivered it has ended, and the next call opens a line of its own
 * after it. Once the turn has gone quiet (`QuietTurn`), its text is neither
 * passed on nor stored, and a turn that ends quiet takes back the words it
 * stored before: a quiet turn is its activity lines and no message.
 */
export class TurnTranscript {
  private position = 1;
  private pending = '';
  /** The blocks of text stored so far. */
  private blocks = 0;
  private activity: BotMessageEntity | null = null;
  /**
   * The line each call still running was put on, by call id: a steer or a
   * shown image closes the line for new calls, never for the calls on it,
   * whose ends still land there.
   */
  private readonly running = new Map<string, BotMessageEntity>();
  /** The messages of words stored so far, which a quiet end takes back. */
  private readonly quiet = new QuietTurn<BotMessageEntity>();
  private outcome: TranscriptOutcome = {
    reason: 'failed',
    error: 'The turn ended without saying how',
    failure: 'other',
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    context: null,
    planLimits: null,
    limited: null,
  };

  constructor(private readonly turn: BotTurnEntity) {}

  apply(event: BotEngineEvent): TranscriptWrite[] {
    switch (event.type) {
      case 'text.delta':
        if (this.quiet.silent) return [];
        this.activity = null;
        this.pending += event.text;
        return [{ kind: 'text', block: this.blocks, text: event.text }];
      case 'text.done':
        this.pending = '';
        // Stored first, then forgotten: a chat that connects between the two reads both.
        return [...this.say(event.text), { kind: 'settled' }];
      case 'tool.started':
        return this.started(event.callId, event.name, event.input);
      case 'tool.finished':
        return this.finished(event);
      case 'retrying':
        return [{ kind: 'retrying', reason: event.reason }];
      case 'compacted':
        return [{ kind: 'insert', message: this.compaction(event) }];
      case 'working':
        return [];
      case 'steered':
        this.quiet.steered();
        this.activity = null;
        return event.steers.map((steer) => ({
          kind: 'steer' as const,
          messageId: steer.id,
          position: this.position++,
        }));
      case 'usage':
        this.outcome.inputTokens += event.inputTokens;
        this.outcome.outputTokens += event.outputTokens;
        this.outcome.cacheReadTokens += event.cacheReadTokens ?? 0;
        this.outcome.cacheWriteTokens += event.cacheWriteTokens ?? 0;
        this.outcome.context = event.context ?? this.outcome.context;
        this.outcome.planLimits = event.limits ?? this.outcome.planLimits;
        return [];
      case 'done': {
        const reset = providerResetOf(event, this.outcome.planLimits);
        if (reset) {
          const system = BOT_PROVIDER_CATALOG[this.turn.provider].label;
          this.outcome.limited = laterLimit(this.outcome.limited, { system, resetAt: reset });
        }
        this.outcome.reason = event.reason;
        this.outcome.error = event.reason === 'failed' ? (event.error ?? null) : null;
        this.outcome.failure = event.reason === 'failed' ? (event.failure ?? 'other') : null;
        const unsaid = this.pending;
        this.pending = '';
        return [...this.say(unsaid), ...this.unsay()];
      }
    }
  }

  get result(): TranscriptOutcome {
    return this.outcome;
  }

  /**
   * Ends the turn as `turnEnding` says, with what it cost.
   */
  endTurn(now: Date, interruption: TurnInterruption | null): void {
    const { reason, error, failure, ...usage } = this.outcome;
    const ending = turnEnding(interruption, { reason, error, failure });
    this.turn.end(ending.status, now, { ...ending, ...usage });
  }

  private say(text: string): TranscriptWrite[] {
    if (!text.trim()) return [];
    const message = this.quiet.said(() => {
      this.activity = null;
      this.blocks += 1;
      return this.message('assistant', text, []);
    });
    return message ? [{ kind: 'insert', message }] : [];
  }

  private unsay(): TranscriptWrite[] {
    const back = this.quiet.ended();
    if (back.length === 0) return [];
    this.blocks = 0;
    return [{ kind: 'unsay', messageIds: back.map((message) => message.id) }];
  }

  private started(callId: string, name: string, input: unknown): TranscriptWrite[] {
    const step: BotToolStep = {
      callId,
      name,
      input,
      output: null,
      isError: false,
      sessionId: null,
      subagents: null,
      allowedBy: null,
      mailDraft: null,
      visual: null,
      rateLimit: null,
      outcome: null,
    };
    if (this.activity) {
      this.activity.steps.push(step);
      this.running.set(callId, this.activity);
      return [{ kind: 'steps', message: this.activity }];
    }
    this.activity = this.message('activity', '', [step]);
    this.running.set(callId, this.activity);
    return [{ kind: 'insert', message: this.activity }];
  }

  /**
   * A call's end: its words, cut and without the skill reminder, and what the tool said it made: the
   * session it reached, the children it ran, whose tokens are the turn's
   * cost too, the draft it saved, or the images it showed, which follow the
   * line as a message.
   */
  private finished(event: Extract<BotEngineEvent, { type: 'tool.finished' }>): TranscriptWrite[] {
    const { callId, isError, data } = event;
    // The skill reminder is for the model; the person's chat keeps the tool's own words.
    const output = withoutSkillNudge(event.output);
    this.quiet.finished(event.name, isError, data?.[QUIET_DATA_KEY] === 'true');
    const line = this.running.get(callId);
    const step = line?.steps.find((candidate) => candidate.callId === callId);
    if (!line || !step) return [];
    this.running.delete(callId);
    step.output =
      output.length > BOT_TOOL_OUTPUT_MAX ? `${startOf(output, BOT_TOOL_OUTPUT_MAX)}…` : output;
    const limit = rateLimitOfData(data?.[RATE_LIMIT_DATA_KEY]);
    // A limit is a wait, not a failure: the stored step says so once, and
    // every reader draws `isError` as a failure and `rateLimit` as a wait.
    step.isError = isError && limit === null;
    step.rateLimit = limit;
    step.outcome =
      data?.[LOOP_GUARD_DATA_KEY] === 'refused'
        ? erredBecause(output, causeOf('loopGuard'))
        : stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY]);
    const sessionId = data?.sessionId;
    step.sessionId = !isError && isStepSessionId(sessionId) ? sessionId : null;
    step.subagents = isError ? null : toSubagentRuns(data?.[SUBAGENT_DATA_KEY]);
    step.allowedBy = data?.[ALLOWED_BY_DATA_KEY]?.slice(0, BOT_ALLOWED_BY_MAX) ?? null;
    step.mailDraft = isError ? null : toMailDraft(data?.[MAIL_DRAFT_DATA_KEY]);
    step.visual = isError ? null : toVisual(data?.[VISUAL_DATA_KEY]);
    if (limit) this.outcome.limited = laterLimit(this.outcome.limited, limit);
    for (const run of step.subagents ?? []) {
      this.outcome.inputTokens += run.inputTokens;
      this.outcome.outputTokens += run.outputTokens;
      this.outcome.cacheReadTokens += run.cacheReadTokens ?? 0;
      this.outcome.cacheWriteTokens += run.cacheWriteTokens ?? 0;
    }
    const writes: TranscriptWrite[] = [{ kind: 'steps', message: line, callId }];
    const images = isError ? [] : toShownImages(data?.[SHOWN_IMAGES_DATA_KEY]);
    if (images.length > 0) {
      this.activity = null;
      writes.push({ kind: 'insert', message: this.message('assistant', '', [], images) });
    }
    return writes;
  }

  /**
   * The line where the turn folded what it had read: the steps after it go on
   * a new activity line, so each line's calls read in order around it.
   */
  private compaction(event: Extract<BotEngineEvent, { type: 'compacted' }>): BotMessageEntity {
    this.activity = null;
    return BotMessageEntity.createNew({
      organizationId: this.turn.organizationId,
      botId: this.turn.botId,
      conversationId: this.turn.conversationId,
      turnId: this.turn.id,
      role: 'event',
      content: promptText('core/turn-transcript.compaction-content', {
        round: String(Math.round(event.tokensBefore / 1000)),
        round2: String(Math.round(event.tokensAfter / 1000)),
      }),
      event: {
        kind: 'compaction',
        tokensBefore: Math.max(0, Math.round(event.tokensBefore)),
        tokensAfter: Math.max(0, Math.round(event.tokensAfter)),
      },
      steps: [],
      position: this.position++,
    });
  }

  private message(
    role: 'assistant' | 'activity',
    content: string,
    steps: BotToolStep[],
    attachments: readonly BotAttachment[] = [],
  ) {
    return BotMessageEntity.createNew({
      organizationId: this.turn.organizationId,
      botId: this.turn.botId,
      conversationId: this.turn.conversationId,
      turnId: this.turn.id,
      role,
      content,
      steps,
      position: this.position++,
      attachments,
    });
  }
}

/** A retry wait, passed on and never stored, as the bot's stream says it. */
export function passedOnEvent(
  turnId: string,
  write: Extract<TranscriptWrite, { kind: 'retrying' }>,
): BotStreamNudge {
  return { type: 'retrying', turnId, reason: write.reason };
}

/** The message a stored write wrote: the one it inserted or grew, or the steer it placed. */
export function storedMessageId(
  write: Extract<TranscriptWrite, { kind: 'insert' | 'steps' | 'steer' }>,
): string {
  return write.kind === 'steer' ? write.messageId : write.message.id;
}

/** Why a turn whose model went silent failed, in words a person can act on. */
export const STALLED_ERROR = `Stopped: the model sent nothing for ${Duration.milliseconds(BOT_TURN_IDLE_LIMIT_MS).toMinutes()} minutes while no tool ran. This is usually temporary; send it again, or say go on.`;

/** Why a turn the loop guard stopped failed, in words a person can act on. */
export const LOOP_ERROR = `Stopped: the turn kept repeating calls that changed nothing, and ${BOT_TURN_LOOP_REFUSALS} of them were refused. Say what to do differently.`;

/** Why a turn that churned through tool calls without a word to the person failed, in words a person can act on. */
export const ADRIFT_ERROR = `Stopped: the turn made ${BOT_TURN_NO_PROGRESS_CALLS} tool calls without reaching an answer. Narrow the task or say what to do next.`;

/** The words of each way a turn is stopped from outside the engine, other than Stop. */
const INTERRUPTION_ERRORS: Readonly<Record<Exclude<TurnInterruption, 'stop'>, string>> = {
  stalled: STALLED_ERROR,
  loop: LOOP_ERROR,
  adrift: ADRIFT_ERROR,
};

/** How a turn ends: its status, and for a failure its words and kind. */
export interface TurnEnding {
  status: BotTurnEndedStatus;
  error: string | null;
  failure: BotTurnFailure | null;
}

/**
 * How a turn ends, from what stopped it outside (Stop, a silent model, the
 * loop guard) and how its engine said it ended. Stop cancels it; a stall or
 * a loop fails it with its words, and what it wrote is kept. A turn has no
 * step limit, so it can run for hours; an engine that still ends `max_steps`
 * (a run that asked for one) fails as `step_limit`. Otherwise it ends as the engine
 * said. A new way to stop a turn is a member of `TurnInterruption` with its
 * words above, not a branch here.
 */
export function turnEnding(
  interruption: TurnInterruption | null,
  engine: Pick<TranscriptOutcome, 'reason' | 'error' | 'failure'>,
): TurnEnding {
  if (interruption === 'stop') return { status: 'cancelled', error: null, failure: null };
  if (interruption) {
    return { status: 'failed', error: INTERRUPTION_ERRORS[interruption], failure: interruption };
  }
  if (engine.reason === 'max_steps') {
    return {
      status: 'failed',
      error: 'Stopped at the step limit this run was given.',
      failure: 'step_limit',
    };
  }
  return { status: engine.reason, error: engine.error, failure: engine.failure };
}

/**
 * A write of the turn's transcript that Postgres refused: the turn fails as
 * `storage`, so the chat says it was ours, not the model provider's (#728).
 */
export class TurnStorageError extends Error {
  constructor(cause: unknown) {
    super(`The turn could not be saved: ${failureReasonOf(cause)}`, { cause });
    this.name = 'TurnStorageError';
  }
}

/**
 * Call `callId`'s step on `line`, failed in place of a result that could not
 * be stored: the call is the one that fails, with words the model reads in
 * the history, and the rest of the turn goes on. False when the line has no
 * such step.
 */
export function failUnstoredCall(line: BotMessageEntity, callId: string, cause: unknown): boolean {
  const step = line.steps.find((candidate) => candidate.callId === callId);
  if (!step) return false;
  step.output = promptText('core/turn-transcript.fail-unstored-call', {
    start: startOf(failureReasonOf(cause), 200),
  });
  step.isError = true;
  step.sessionId = null;
  step.subagents = null;
  step.mailDraft = null;
  step.visual = null;
  step.rateLimit = null;
  step.outcome = erredBecause(step.output, causeOf('resultNotSaved'));
  return true;
}

/** How much of an engine's own error the chat shows, in characters. */
const ENGINE_FAILURE_MAX = 500;

/** A turn's failure in words a person can act on: the catalog's for ours, the engine's otherwise. */
export function failureReasonOf(error: unknown): string {
  if (error instanceof AppError) return error.message;
  return error instanceof Error ? error.message.slice(0, ENGINE_FAILURE_MAX) : 'The turn failed';
}

/** How a turn that threw ended: its failure in words, and the kind it was. */
export function thrownFailure(error: unknown): { error: string; failure: BotTurnFailure } {
  return { error: failureReasonOf(error), failure: failureKindOf(error) };
}

/**
 * The kind of failure a turn that threw before or around its engine is. A
 * transcript Postgres refused to store is ours, `storage`. A provider with
 * no key or sign-in for the turn is fixed in Settings, so it is a credential
 * failure; ChatGPT refreshing its sign-in passes, so it is
 * the provider being unavailable for a moment. Anything else is not known.
 */
export function failureKindOf(error: unknown): BotTurnFailure {
  if (error instanceof TurnStorageError) return 'storage';
  if (!(error instanceof AppError)) return 'other';
  if (error.code === BotErrors.PROVIDER_KEY_MISSING.code) return 'credential';
  if (error.code === BotErrors.CHATGPT_REFRESHING.code) return 'unavailable';
  return 'other';
}
