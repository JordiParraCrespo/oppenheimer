import type { ModelError } from '../models/model.errors.js';
import type {
  ImagePart,
  ModelEffort,
  ModelMessage,
  ModelProvider,
  TextPart,
  ToolCallPart,
  ToolSpec,
  Usage,
} from '../models/model.types.js';
import type { FailoverPolicy } from './failover.js';

/** One tool the turn may run, as the model sees it and as the turn schedules it. */
export interface TurnTool {
  spec: ToolSpec;
  /**
   * The tool only reads: it starts, changes and sends nothing. Read-only
   * calls next to each other in one answer run side by side.
   */
  readOnly: boolean;
}

/** What a tool answered: what the model reads next. */
export interface TurnToolResult {
  content: (TextPart | ImagePart)[];
  isError: boolean;
}

/** A message the person sent while the turn worked. */
export interface TurnSteer {
  /** The caller's id for it, handed back on `steered`. */
  id: string;
  text: string;
}

/**
 * What the turn talks to, injected: the model, the tools, and where the
 * person's new messages wait. Nothing else reaches outside it, so a turn is
 * tested with fakes of these.
 */
export interface TurnPorts {
  model: ModelProvider;
  tools: {
    readonly list: readonly TurnTool[];
    /** Never throws: a failure is a result with `isError`. */
    run(call: ToolCallPart, signal: AbortSignal): Promise<TurnToolResult>;
  };
  /** Absent: a failed model call ends the turn at once. */
  failover?: FailoverPolicy;
  /** Absent: nothing the person sends meanwhile reaches this turn. */
  steering?: {
    /** What was sent since the last ask, now the turn's; none is an empty list. */
    take(): Promise<readonly TurnSteer[]>;
  };
}

export interface TurnInput {
  model: string;
  system: string;
  /** The conversation so far, ending with the message this turn answers. */
  messages: readonly ModelMessage[];
  effort?: ModelEffort | null;
  cacheKey?: string;
  maxOutputTokens?: number;
  /** Model calls before the turn ends as `max_steps`; absent, no limit. */
  maxSteps?: number;
}

/**
 * Why the turn goes on to another model call:
 * - `tool_results`: the model called tools and now reads their results;
 * - `steered`: and the person wrote meanwhile, now a message of the turn.
 */
export type ContinueReason = 'tool_results' | 'steered';

/**
 * Why the turn ended:
 * - `answered`: the model answered without calling a tool;
 * - `stopped`: Stop (the signal) ended it;
 * - `max_steps`: it used the model calls it was given;
 * - `max_tokens`: the answer hit the output limit;
 * - `refused`: the provider's safety layer declined;
 * - `failed`: the model call failed (`error` says how).
 */
export type EndReason = 'answered' | 'stopped' | 'max_steps' | 'max_tokens' | 'refused' | 'failed';

export type TurnEvent =
  | { type: 'text.delta'; text: string }
  | { type: 'thinking.delta'; text: string }
  /**
   * The model is writing what the chat does not show (a tool call's input):
   * the turn is alive, though no text moves.
   */
  | { type: 'writing' }
  /** One text block of an answer, complete. */
  | { type: 'text.done'; text: string }
  | { type: 'tool.started'; call: ToolCallPart }
  | { type: 'tool.finished'; call: ToolCallPart; result: TurnToolResult }
  /** The person's messages became messages of the turn, after the results of `afterCallId`. */
  | { type: 'steered'; steers: readonly TurnSteer[]; afterCallId: string }
  /** A model call failed before showing anything, and is sent again after `afterMs`. */
  | { type: 'retrying'; attempt: number; afterMs: number; error: ModelError }
  /** What one model call spent, and the turn so far. */
  | { type: 'usage'; step: Usage; total: Usage }
  | { type: 'continue'; reason: ContinueReason; step: number }
  /**
   * Last, always, exactly once. `messages` is what the turn added to the
   * conversation, in order: the answers, every tool call's result, the
   * messages the person sent meanwhile.
   */
  | {
      type: 'end';
      reason: EndReason;
      messages: readonly ModelMessage[];
      usage: Usage;
      error?: ModelError;
    };
