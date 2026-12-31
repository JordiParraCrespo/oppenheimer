import type {
  BotAccount,
  BotEngineEvent,
  BotEngineFailure,
  BotEngineTool,
  BotSteering,
  BotTurnInput,
} from '@oppenheimer/agents-sdk';
import { LlmRateLimitError } from '@oppenheimer/backend-llm';

/** A turn's vocabulary is the SDK's; this file adds what the engines on an agent SDK and on a host take. */
export {
  BOT_ENGINE_END_REASONS,
  BOT_ENGINE_FAILURES,
  type BotEffort,
  type BotEngineEvent,
  type BotEngineFailure,
  type BotEngineTool,
  type BotEngineToolCall,
  type BotEngineToolResult,
  type BotPlanLimits,
  type BotPlanWindow,
  type BotProvider,
  type BotSteer,
  type BotSteering,
  type BotToolData,
  type BotTurnContext,
  type BotTurnImage,
} from '@oppenheimer/agents-sdk';

/** The loop a turn runs on: an agent SDK, or Oppenheimer's own. */
export type BotEngineChoice = 'sdk' | 'own';

export interface BotTurnRequest extends BotAccount, BotTurnInput {
  tools: BotEngineTool[];
  /**
   * Whether the engine offers its own tools (the Claude engine's web search
   * and to-do list) beside `tools`. Default true; a completion turns them off.
   */
  engineTools?: boolean;
  /**
   * Whether the turn compacts mid-turn past `compactionThreshold`. Default
   * true; a completion turns it off, being the call that writes a summary.
   */
  compaction?: boolean;
  signal: AbortSignal;
  /** Absent: nothing the person sends meanwhile reaches this turn. */
  steering?: BotSteering;
  /**
   * Which loop runs the turn: the provider's agent SDK (`sdk`, the default)
   * or Oppenheimer's own (`own`, `@oppenheimer/agents-sdk`), which bots
   * move to one rollout at a time. A turn on the bot's host, and one on a
   * Claude subscription's token, stay where they run whatever this says
   * (`createBotEngine`).
   */
  engine?: BotEngineChoice;
  /**
   * Present: the turn runs on the bot's home host, as Claude Code in the
   * bot's own folder there (`ClaudeHostBotEngine`), instead of here. Its
   * `tools` are not offered there yet.
   */
  host?: BotHostTurn;
}

/** Where and in which conversation a turn on the bot's home host runs. */
export interface BotHostTurn {
  /** Null when the bot runs on its host but has none: the turn fails saying so. */
  hostId: string | null;
  /** The bot's own folder's name on the host. */
  home: string;
  /** The Claude Code conversation the chat continues; absent on its first turn there. */
  conversation?: string;
  /** Keeps the conversation the run reports, so the next turn continues it. */
  remember(conversation: string): Promise<void>;
  /** The bot's home, when the turn runs in one: the manual takes the system prompt's place. */
  files?: BotHomeTurnFiles;
  /**
   * The turn answers someone other than the owner: the host runs it outside
   * the home, with no tools of Claude Code's and none of the host's settings.
   */
  guest?: boolean;
}

/** What a turn brings for the bot's home on its host: the files the runner writes there. */
export interface BotHomeTurnFiles {
  bot: { id: string; name: string; workspaceId: string };
  /** `AGENTS.md`, rendered for this turn. */
  manual: string;
  /** `USER.md`. */
  userFile: string;
  /** What a new home starts with; a home that has the file keeps its own. */
  seed: { soul?: string; instructions?: string; memory?: string };
  /** The turn, named in the home's commit. */
  turnId: string;
}

/**
 * One answer to one message, with no tools and no history: a request for
 * text the caller keeps (a conversation's summary), on the same provider,
 * model and key a turn would use.
 */
export type BotCompletionRequest = Pick<
  BotTurnRequest,
  | 'provider'
  | 'apiKey'
  | 'accountId'
  | 'baseUrl'
  | 'model'
  | 'effort'
  | 'cacheKey'
  | 'systemPrompt'
  | 'message'
  | 'signal'
  | 'scratchDir'
>;

/** What one completion spent: input (cached or not), output, and the cache's share of the input. */
export interface BotCompletionUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** A completion's text, and what it spent when the provider said. */
export interface BotCompletion {
  text: string;
  usage: BotCompletionUsage | null;
}

/**
 * A completion that did not complete for any reason but a rate limit: the
 * turn's reason, and the kind of failure the engine named (null when it named
 * none, as on a cancel). The kind is what lets a caller tell the provider
 * refusing the account (`usage_limit`, `credential`), which no retry fixes,
 * from a fault worth reporting.
 *
 * A rate limit stays `LlmRateLimitError` on purpose, not a kind of this one:
 * it is the one rate-limit type both model stacks raise (this package's
 * `complete` and `@oppenheimer/backend-llm`'s), so a caller handles a model's
 * rate limit once, whichever stack refused (`.agents/rules/integrations.md`).
 * A caller that needs every kind reads both, in one place (the API's
 * `bot-summaries` worker, `refusalOf`).
 */
export class BotCompletionError extends Error {
  override readonly name = 'BotCompletionError';

  constructor(
    message: string,
    readonly failure: BotEngineFailure | null,
  ) {
    super(message);
  }

  /** What a log may hold of it: the message quotes the provider's answer. */
  logText(): string {
    return this.failure ?? 'unnamed';
  }
}

/** What makes a run a completion: one step, none of our tools and none of the engine's. */
const COMPLETION_MAX_STEPS = 1;

/** A fresh one each call: the request's `tools` is a mutable array. */
function completionShape(): Pick<
  BotTurnRequest,
  'tools' | 'engineTools' | 'maxSteps' | 'compaction'
> {
  return { tools: [], engineTools: false, maxSteps: COMPLETION_MAX_STEPS, compaction: false };
}

/**
 * Whether `request` is one `BotEngine.complete` made, rather than a turn: the
 * one test of it, next to the shape it tests, so a wrapper that tells the two
 * apart (the API's engine metrics) cannot drift from what `complete` sends.
 */
export function isCompletionRequest(request: BotTurnRequest): boolean {
  return (
    request.maxSteps === COMPLETION_MAX_STEPS &&
    request.tools.length === 0 &&
    request.engineTools === false
  );
}

/**
 * Runs one turn of a bot. The stream never throws once iteration starts:
 * every turn ends with exactly one `done`, and nothing follows it.
 */
export abstract class BotEngine {
  abstract run(request: BotTurnRequest): AsyncIterable<BotEngineEvent>;

  /**
   * A completion: one model round trip with no tool at all, ours or the
   * engine's, through `run`, so it holds to the same contract (no key in an
   * error, abort honoured). Resolves to the text the model wrote; rejects
   * with the turn's reason when it does not complete, as an
   * `LlmRateLimitError` (`@oppenheimer/backend-llm`, the type both model
   * stacks raise) when the provider refused for rate or quota, and as a
   * `BotCompletionError` naming the kind of failure otherwise.
   */
  async complete(request: BotCompletionRequest): Promise<string> {
    return (await this.completeWithUsage(request)).text;
  }

  /**
   * `complete`, with what the call spent as the provider reported it, so a
   * caller that answers for the spend (a bot's usage) can record it. The
   * usage is null when the provider said nothing.
   */
  async completeWithUsage(request: BotCompletionRequest): Promise<BotCompletion> {
    const texts: string[] = [];
    let usage: BotCompletionUsage | null = null;
    for await (const event of this.run({ ...request, history: [], ...completionShape() })) {
      if (event.type === 'text.done') texts.push(event.text);
      if (event.type === 'usage') {
        usage = {
          inputTokens: event.inputTokens,
          outputTokens: event.outputTokens,
          cacheReadTokens: event.cacheReadTokens ?? 0,
          cacheWriteTokens: event.cacheWriteTokens ?? 0,
        };
      }
      if (event.type === 'done' && event.reason !== 'completed') {
        const reason = event.error ?? `The completion ended ${event.reason}.`;
        if (event.rateLimit) {
          throw new LlmRateLimitError(request.provider, reason, event.rateLimit.resetAt);
        }
        throw new BotCompletionError(reason, event.failure ?? null);
      }
    }
    return { text: texts.join('\n\n').trim(), usage };
  }
}

/**
 * The most a turn holds before it compacts, whatever the model's window: on
 * a 1M model a turn folds here, where Claude Code's own default does. Past it
 * every call of a long turn gets slower and dearer, and the model uses what is
 * far back less well.
 */
export const BOT_COMPACTION_MAX_TOKENS = 400_000;

/**
 * The window a turn assumes when nobody knows its model's: the smallest a
 * provider here offers, so a turn never runs past one it cannot see.
 */
export const BOT_FALLBACK_WINDOW = 200_000;

/** The share of the window, in percent, past which a turn compacts. */
export const BOT_COMPACTION_PERCENT = 70;

/** What compaction keeps word for word: the newest of what the turn read, about this many tokens. */
export const BOT_COMPACTION_KEEP_TOKENS = 20_000;

/** The tokens past which a turn on a model of `window` compacts. */
export function compactionThreshold(window: number | null | undefined): number {
  const known = window && window > 0 ? window : BOT_FALLBACK_WINDOW;
  return Math.min(Math.floor((known * BOT_COMPACTION_PERCENT) / 100), BOT_COMPACTION_MAX_TOKENS);
}
