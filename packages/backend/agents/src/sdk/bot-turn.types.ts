import type { FailoverPolicy, ModelProvider } from '@oppenheimer/backend-engine';
import type { BotEngineTool, BotSteering, BotTurnRequest } from '../bot-engine';

/**
 * What one turn answers: the bot's settings, the conversation so far and the
 * message. The host reads it from wherever it keeps them; the SDK stores
 * nothing, and what the turn adds comes back as events.
 */
export type BotTurnInput = Pick<
  BotTurnRequest,
  | 'model'
  | 'effort'
  | 'cacheKey'
  | 'systemPrompt'
  | 'history'
  | 'message'
  | 'images'
  | 'maxSteps'
  | 'contextWindow'
  | 'scratchDir'
>;

/**
 * The provider account the host runs the turn on. The host picks it, checks
 * its `baseUrl` and refreshes its token; the SDK uses it for this turn and
 * keeps its key out of every event.
 */
export type BotAccount = Pick<BotTurnRequest, 'provider' | 'apiKey' | 'accountId' | 'baseUrl'>;

/** How the host reaches an account's model. */
export interface BotModelPort {
  /**
   * The model the turn talks to: `createModelProvider` over the host's own
   * `Transport`, or a `ModelProvider` of its own. A throw ends the turn as a
   * `credential` failure, before any call.
   */
  open(account: BotAccount): ModelProvider;
}

/** What the host owns and one turn runs over. */
export interface BotTurnHost {
  account: BotAccount;
  /**
   * What the bot may do. `run` is the host's code in the host's process, so
   * its policy (who may, what needs approval, how long) is decided there: a
   * call it refuses is an `isError` result the model reads.
   */
  tools: readonly BotEngineTool[];
  /** Absent: nothing the person sends meanwhile reaches this turn. */
  steering?: BotSteering;
  /** Absent: the account's provider, over HTTP. */
  models?: BotModelPort;
  /** Whether a failed model call is sent again. Absent: `RetryFailoverPolicy`. */
  failover?: FailoverPolicy;
}
