import {
  BotEngine,
  type BotEngineChoice,
  type BotEngineEvent,
  type BotProvider,
  type BotTurnRequest,
} from './bot-engine';
import { ClaudeBotEngine } from './claude/claude-bot-engine';
import { ClaudeHostBotEngine, type HostTurnTransport } from './claude/claude-host-bot-engine';
import { ChatgptBotEngine } from './openai/chatgpt-bot-engine';
import { GeminiBotEngine } from './openai/gemini-bot-engine';
import { OpenAiBotEngine } from './openai/openai-bot-engine';
import { XaiBotEngine } from './openai/xai-bot-engine';
import { OwnBotEngine } from './own/own-bot-engine';
import { failed, guardTurn } from './turn';

/** Sends each turn to the engine its provider runs on. */
class ProviderBotEngine extends BotEngine {
  constructor(private readonly engines: Record<BotProvider, BotEngine>) {
    super();
  }

  run(request: BotTurnRequest): AsyncIterable<BotEngineEvent> {
    const engine = Object.hasOwn(this.engines, request.provider)
      ? this.engines[request.provider]
      : undefined;
    if (!engine) {
      return guardTurn(request, () => [failed(`Unknown provider: ${String(request.provider)}`)]);
    }
    return engine.run(request);
  }
}

/**
 * Sends a turn that names a host (`BotTurnRequest.host`) to the engine that
 * runs it there, and every other turn to the providers' engines.
 */
class RuntimeBotEngine extends BotEngine {
  constructor(
    private readonly inApi: BotEngine,
    private readonly onHost: BotEngine,
    private readonly own: BotEngine,
  ) {
    super();
  }

  run(request: BotTurnRequest): AsyncIterable<BotEngineEvent> {
    if (request.host) return this.onHost.run(request);
    return runsOnOwnLoop(request) ? this.own.run(request) : this.inApi.run(request);
  }
}

/** A Claude subscription's token (`claude setup-token`), which only Claude Code may use. */
const SUBSCRIPTION_TOKEN = /^sk-ant-oat/;

/**
 * Whether a turn runs on Oppenheimer's own loop: asked for, and not on a
 * subscription sign-in. A Claude subscription's token stays on the Claude
 * Agent SDK, a ChatGPT sign-in on the OpenAI one, which reports the plan's
 * usage windows.
 */
export function runsOnOwnLoop(
  request: Pick<BotTurnRequest, 'engine' | 'provider' | 'apiKey'>,
): boolean {
  return (
    request.engine === 'own' &&
    request.provider !== 'chatgpt' &&
    !SUBSCRIPTION_TOKEN.test(request.apiKey)
  );
}

/**
 * The engine for every provider: `anthropic`, `glm` and `deepseek` on Claude,
 * `openai`, `chatgpt`, `xai` and `gemini` on OpenAI. With a way to the bots' hosts, a
 * turn that names its host runs there as Claude Code; without one, such a
 * turn fails saying so. `own` runs the turns meant for Oppenheimer's own
 * loop (`runsOnOwnLoop`): a host that has its own adapter on the bot turn
 * SDK (`./sdk`) passes it.
 */
export function createBotEngine(
  hosts?: HostTurnTransport,
  own: BotEngine = new OwnBotEngine(),
): BotEngine {
  const providers = providerEngine();
  return new RuntimeBotEngine(providers, hosts ? new ClaudeHostBotEngine(hosts) : noHosts, own);
}

/** Refuses every turn: this deployment has no way to its hosts. */
const noHosts = new (class extends BotEngine {
  run(request: BotTurnRequest): AsyncIterable<BotEngineEvent> {
    return guardTurn(request, () => [failed('This server cannot run a bot’s turn on its host.')]);
  }
})();

function providerEngine(): BotEngine {
  const claude = new ClaudeBotEngine();
  return new ProviderBotEngine({
    anthropic: claude,
    glm: claude,
    openai: new OpenAiBotEngine(),
    chatgpt: new ChatgptBotEngine(),
    xai: new XaiBotEngine(),
    gemini: new GeminiBotEngine(),
    deepseek: claude,
  });
}

/** The providers that run on the OpenAI engine (the Responses API, or Chat Completions for Gemini). */
const OPENAI_ENGINE_PROVIDERS: ReadonlySet<BotProvider> = new Set([
  'openai',
  'chatgpt',
  'xai',
  'gemini',
]);

/**
 * What a provider's engine lets a bot do on its own, beside the tools the
 * request brings, in words for the prompt. The Claude engine keeps web
 * search (run on the provider's side) and a to-do list (`BUILT_IN_TOOLS`),
 * except on DeepSeek, whose endpoint runs no search, where only the list is
 * left (`claudeBuiltInTools`); the OpenAI engine (`openai`, and `chatgpt`,
 * `xai` and `gemini` on it) runs the request's tools and nothing else, and
 * so does Oppenheimer's own loop (`engine: 'own'`), which offers none yet.
 */
export function engineCapabilities(
  provider: BotProvider,
  engine: BotEngineChoice = 'sdk',
): readonly string[] {
  if (engine === 'own' || OPENAI_ENGINE_PROVIDERS.has(provider)) return [];
  const todo = 'Keep a short to-do list of your own steps for this turn.';
  return provider === 'deepseek' ? [todo] : ['Search the web (web search).', todo];
}
