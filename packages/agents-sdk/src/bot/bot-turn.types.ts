import type { ModelProvider } from '../models/model.types.js';
import type { FailoverPolicy } from '../turn/failover.js';

/**
 * Who answers a bot's turn. `glm` is z.ai's Anthropic-compatible endpoint;
 * `chatgpt` is a ChatGPT subscription, through the backend the Codex CLI uses;
 * `xai` is Grok, through xAI's Responses API; `gemini` is a Gemini API key,
 * through the Gemini API's OpenAI-compatible Chat Completions; `deepseek` is
 * DeepSeek's Anthropic-compatible endpoint.
 */
export type BotProvider =
  | 'anthropic'
  | 'glm'
  | 'openai'
  | 'chatgpt'
  | 'xai'
  | 'gemini'
  | 'deepseek';

/** How hard the model thinks. Each engine maps it to what its SDK takes. */
export type BotEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/**
 * What a call made, as data beside its words (the session it started): the
 * model never reads it, and `tool.finished` hands it back to the caller.
 */
export type BotToolData = Readonly<Record<string, string>>;

/** What one of our tools answers: the words the model reads, and what it made. */
export interface BotEngineToolResult {
  content: string;
  isError?: boolean;
  data?: BotToolData;
  /**
   * Images the model reads with the words, in order (a screenshot). They
   * reach the model and nothing else: no event carries them, so the caller
   * offers such a tool only to a model that reads images.
   */
  images?: readonly BotTurnImage[];
}

/** What one call of a tool runs with. */
export interface BotEngineToolCall {
  signal: AbortSignal;
  /** The id `tool.started` and `tool.finished` carry for this call, when the SDK names it. */
  callId?: string;
}

/** A message the person sent while the turn ran, for the turn to take in. */
export interface BotSteer {
  /** The caller's id for it (the stored message), handed back on `steered`. */
  id: string;
  text: string;
}

/**
 * Where a running turn picks up what the person sent while it worked
 * (Codex's `turn/steer`). The engine asks after each of our tool calls,
 * before the model reads the call's result: what `take` answers is
 * delivered then, riding that result, and the caller hands each one over
 * once. A turn that calls no tool of ours never asks, so what the person
 * sent waits for the turn after it.
 */
export interface BotSteering {
  /** What was sent since the last ask, now the turn's; none is an empty list. A throw delivers nothing. */
  take(): Promise<readonly BotSteer[]>;
}

/** One tool the model may call during a turn, described by JSON Schema. */
export interface BotEngineTool {
  /** snake_case; the name the model sees and every event carries. */
  name: string;
  description: string;
  /** JSON Schema of an object: the tool's input. */
  inputSchema: Record<string, unknown>;
  /**
   * Whether the engine may leave the definition out of the request until the
   * model looks for it (tool search), so a bot with many tools does not send
   * them all on every turn. A tool that is not may never wait: the bot's own
   * (memory, skills, questions). An engine without tool search sends it as
   * usual.
   */
  deferrable?: boolean;
  /**
   * The tool only reads: it starts, changes and sends nothing. An engine that
   * runs calls side by side only when they are safe to (Claude Code, through
   * MCP's `readOnlyHint`) may run several of these at once.
   */
  readOnly?: boolean;
  /** A throw is reported to the model as an error result; it never ends the turn. */
  run(input: unknown, context: BotEngineToolCall): Promise<BotEngineToolResult>;
}

/** An image the turn's message carries, as the person sent it. */
export interface BotTurnImage {
  /** The formats every engine here reads. */
  mimeType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  /** The bytes, base64-encoded. */
  data: string;
}

/**
 * What one turn answers: the bot's settings, the conversation so far and the
 * message. The host reads it from wherever it keeps them; the SDK stores
 * nothing, and what the turn adds comes back as events.
 */
export interface BotTurnInput {
  model: string;
  /** Ignored by a model or endpoint that takes no effort setting. */
  effort?: BotEffort | null;
  /**
   * A stable id for the conversation the turn continues, the same on every
   * turn of it. A provider whose prompt cache lives per server sends the
   * requests that carry one key to the same server: the Responses API's
   * `prompt_cache_key` (OpenAI, ChatGPT's backend, xAI). Absent, the
   * provider routes each request on its own, and most of them miss. The
   * Claude engine has no use for it: Claude Code marks what to cache itself.
   */
  cacheKey?: string;
  systemPrompt: string;
  /** Earlier turns, oldest first. */
  history: { role: 'user' | 'assistant'; text: string }[];
  /** This turn's user message. */
  message: string;
  /**
   * Images sent with `message`, in the order they were attached; none when
   * absent. The caller sends them only to a provider whose models read them.
   */
  images?: readonly BotTurnImage[];
  /**
   * Model round trips before the turn ends with `max_steps`. Absent: no
   * limit, and the turn runs until the model answers without a tool call,
   * so a task can run for hours. A run with a narrow job (a completion, a
   * subagent) passes one.
   */
  maxSteps?: number;
  /**
   * The model's context window in tokens, when the caller knows it. Mid-turn
   * compaction takes its share of it, up to `BOT_COMPACTION_MAX_TOKENS`
   * (`compactionThreshold`). Claude Code knows an Anthropic model's own and
   * is told this one only for GLM and DeepSeek, which it does not recognize.
   */
  contextWindow?: number | null;
  /**
   * A directory the engine may write in for this turn; the caller creates and
   * deletes it. Optional: only the Claude engine needs one (Claude Code runs
   * in it), and without one it makes its own for the turn and removes it.
   */
  scratchDir?: string;
}

/**
 * The provider account the host runs the turn on. The host picks it, checks
 * its `baseUrl` and refreshes its token; the SDK uses it for this turn and
 * keeps its key out of every event.
 */
export interface BotAccount {
  provider: BotProvider;
  /**
   * Passed per call; the package never reads a key from the environment. For
   * `chatgpt` it is the ChatGPT sign-in's access token, refreshed by the caller.
   */
  apiKey: string;
  /** The ChatGPT account the access token acts for. Required for `chatgpt`, ignored otherwise. */
  accountId?: string;
  /** Overrides the provider's default endpoint. */
  baseUrl?: string;
}

/** One of a subscription's usage windows: the share used, 0–100, and when it resets. */
export interface BotPlanWindow {
  usedPercent: number;
  resetsAt: Date | null;
}

/**
 * A subscription's usage windows as the provider reported them on the
 * turn's last answer: the 5-hour one and the weekly one, each absent when it
 * did not say. Only a sign-in to a subscription has them (ChatGPT's); a
 * provider on an API key bills per token instead.
 */
export interface BotPlanLimits {
  fiveHour: BotPlanWindow | null;
  sevenDay: BotPlanWindow | null;
}

/**
 * What the model's context held when it gave the turn's last answer: what
 * that call was sent, cached or not, and the window it is read against when
 * the engine knows it.
 */
export interface BotTurnContext {
  tokens: number;
  window: number | null;
}

export type BotEngineEvent =
  | { type: 'text.delta'; text: string }
  | { type: 'text.done'; text: string }
  | { type: 'tool.started'; callId: string; name: string; input: unknown }
  | {
      type: 'tool.finished';
      callId: string;
      name: string;
      output: string;
      isError: boolean;
      /** What one of our tools said the call made; absent for the engine's own tools. */
      data?: BotToolData;
    }
  /**
   * What the person sent while the turn worked reached the model, with the
   * result of call `callId`: follows that call's `tool.finished`, whose
   * `output` is the tool's own, without them.
   */
  | { type: 'steered'; callId: string; steers: readonly BotSteer[] }
  /**
   * The provider refused a call and the engine waits to try it again (a
   * rate limit, or the provider overloaded or down); `delayMs` when it said
   * how long. Nothing is lost: the turn goes on, or ends `failed`.
   */
  | { type: 'retrying'; reason: 'rate_limit' | 'unavailable'; delayMs: number | null }
  /**
   * The context was folded mid-turn: what the model had read so far was
   * replaced by a summary, so the turn goes on below its window
   * (`compactionThreshold`). The tokens are estimates of what the next
   * call would have been sent, before and after.
   */
  | { type: 'compacted'; tokensBefore: number; tokensAfter: number }
  /**
   * The model is producing what the chat does not show yet (its reasoning,
   * the input of a tool call it is writing): the turn is alive. Sent at most
   * once every `BOT_ENGINE_WORKING_EVERY_MS`, and never counted as said.
   */
  | { type: 'working' }
  | {
      type: 'usage';
      /** Summed over every call the turn made, cached or not. */
      inputTokens: number;
      outputTokens: number;
      /**
       * How much of `inputTokens` was read from the provider's prompt cache,
       * and how much was written to it, which Anthropic and OpenAI (from
       * GPT-5.6) charge at a rate of its own. Absent when the provider did
       * not say.
       */
      cacheReadTokens?: number;
      cacheWriteTokens?: number;
      context?: BotTurnContext;
      limits?: BotPlanLimits;
    }
  | {
      type: 'done';
      reason: (typeof BOT_ENGINE_END_REASONS)[number];
      error?: string;
      /** Set on a `failed` end: what kind of failure it was, so the chat can say whether a retry helps. */
      failure?: BotEngineFailure;
      /**
       * Set on a `failed` end the provider refused for rate or quota (a
       * `429`, its code in the stream, or the SDK naming a rate limit): when it
       * said it may be called again, or null when it did not say.
       */
      rateLimit?: { resetAt: Date | null };
    };

/** How a turn's `done` says it ended: finished, stopped by its signal, out of the model calls it was given, or failed. */
export const BOT_ENGINE_END_REASONS = ['completed', 'cancelled', 'max_steps', 'failed'] as const;

/**
 * Why a turn failed, as far as the engine can tell from the provider's
 * answer: a rate limit, a spent quota or credit, a refused key or sign-in,
 * a request the provider refused (its content, the model), the provider
 * down or unreachable, the turn's context full past what compaction could
 * free, a host that does not let the agent run on it, or none of those.
 */
export const BOT_ENGINE_FAILURES = [
  'rate_limit',
  'usage_limit',
  'credential',
  'refused',
  'unavailable',
  'context',
  'host_blocked',
  'other',
] as const;
export type BotEngineFailure = (typeof BOT_ENGINE_FAILURES)[number];

/** How the host reaches an account's model. */
export interface BotModelPort {
  /**
   * The model the turn talks to: `createModelProvider` over the host's own
   * `Transport`, or a `ModelProvider` of its own. A throw ends the turn as a
   * `credential` failure, before any call.
   */
  open(account: BotAccount): ModelProvider;
}

/** What the host owns whichever way it reaches the model. */
interface BotTurnTools {
  /**
   * What the bot may do. `run` is the host's code in the host's process, so
   * its policy (who may, what needs approval, how long) is decided there: a
   * call it refuses is an `isError` result the model reads.
   */
  tools: readonly BotEngineTool[];
  /** Absent: nothing the person sends meanwhile reaches this turn. */
  steering?: BotSteering;
  /** Whether a failed model call is sent again. Absent: `RetryFailoverPolicy`. */
  failover?: FailoverPolicy;
}

/** A host that holds the provider's key itself: a server, a CLI. */
export interface BotAccountHost extends BotTurnTools {
  account: BotAccount;
  /** Absent: the account's provider, over HTTP. */
  models?: BotModelPort;
  model?: undefined;
}

/**
 * A host with no key to give: a web page, whose own gateway reaches the
 * model and holds the credential somewhere the page cannot read.
 */
export interface BotGatewayHost extends BotTurnTools {
  model: ModelProvider;
  account?: undefined;
  models?: undefined;
}

/** What the host owns and one turn runs over. */
export type BotTurnHost = BotAccountHost | BotGatewayHost;
