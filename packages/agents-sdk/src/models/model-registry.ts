import { HttpSseTransport } from '../transport/http-sse.transport.js';
import type { Transport } from '../transport/transport.js';
import { AnthropicMessagesProvider } from './anthropic-messages.provider.js';
import { ModelError } from './model.errors.js';
import type { ModelEffort, ModelProvider } from './model.types.js';
import { OpenAiChatCompletionsProvider } from './openai-chat-completions.provider.js';
import { OpenAiResponsesProvider } from './openai-responses.provider.js';

/** The providers a bot can name; the same ids as the bot's settings. */
export const MODEL_PROVIDER_IDS = [
  'anthropic',
  'glm',
  'deepseek',
  'openai',
  'chatgpt',
  'xai',
  'gemini',
] as const;
export type ModelProviderId = (typeof MODEL_PROVIDER_IDS)[number];

/** What the bot's settings say about where its model is. Keys come in here, never from the environment. */
export interface ModelProviderSettings {
  provider: ModelProviderId;
  /** The workspace's key; for `chatgpt` the sign-in's access token. */
  apiKey: string;
  /**
   * Overrides the provider's endpoint. Deployment configuration only: the
   * engine calls it and returns the start of its error bodies, so a value a
   * workspace or a bot can set is checked where that setting is validated
   * (https, and no private or loopback address) before it reaches here.
   */
  baseUrl?: string;
  /** The ChatGPT account the access token acts for. Required for `chatgpt`. */
  accountId?: string;
}

/**
 * The effort levels each provider takes, lowest first, from the coding-agent
 * catalog's lists (`@oppenheimer/shared`, `agents/effort-levels.ts`) and
 * the bot catalog: a level above the provider's highest is sent as its
 * highest rather than refused with a 400. A model that takes fewer, or none,
 * is the bot catalog's to offer.
 */
const CLAUDE: readonly ModelEffort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const GLM: readonly ModelEffort[] = ['low', 'medium', 'high'];
const DEEPSEEK: readonly ModelEffort[] = ['low', 'high', 'max'];
const CODEX: readonly ModelEffort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const GROK: readonly ModelEffort[] = ['low', 'medium', 'high', 'xhigh'];
const GEMINI: readonly ModelEffort[] = ['low', 'medium', 'high', 'xhigh'];

/** A Claude subscription's token (`claude setup-token`), which only Claude Code may use. */
const SUBSCRIPTION_TOKEN = /^sk-ant-oat/;

/**
 * The adapter for a bot's provider: which wire it speaks, where, and what it
 * lacks. GLM and DeepSeek are Anthropic Messages with another endpoint and a
 * bearer token; DeepSeek reads no images (`BOT_PROVIDER_CATALOG`); xAI and
 * ChatGPT are Responses; Gemini is Chat Completions.
 */
export function createModelProvider(
  settings: ModelProviderSettings,
  transport: Transport = new HttpSseTransport(),
): ModelProvider {
  const { provider, apiKey } = settings;
  const at = (fallback: string) => settings.baseUrl ?? fallback;
  switch (provider) {
    case 'anthropic':
      if (SUBSCRIPTION_TOKEN.test(apiKey)) {
        throw new ModelError(
          'auth',
          provider,
          'anthropic: a Claude subscription token runs on the Claude Agent SDK engine, not this one.',
        );
      }
      return new AnthropicMessagesProvider(
        {
          id: provider,
          apiKey,
          baseUrl: at('https://api.anthropic.com'),
          auth: 'x-api-key',
          images: true,
          effort: CLAUDE,
          defaultMaxOutputTokens: 64_000,
        },
        transport,
      );
    case 'glm':
      return new AnthropicMessagesProvider(
        {
          id: provider,
          apiKey,
          baseUrl: at('https://api.z.ai/api/anthropic'),
          auth: 'bearer',
          images: false,
          effort: GLM,
          defaultMaxOutputTokens: 32_000,
        },
        transport,
      );
    case 'deepseek':
      return new AnthropicMessagesProvider(
        {
          id: provider,
          apiKey,
          baseUrl: at('https://api.deepseek.com/anthropic'),
          auth: 'bearer',
          images: false,
          effort: DEEPSEEK,
          defaultMaxOutputTokens: 32_000,
        },
        transport,
      );
    case 'openai':
      return new OpenAiResponsesProvider(
        {
          id: provider,
          apiKey,
          baseUrl: at('https://api.openai.com/v1'),
          images: true,
          effort: CODEX,
          reasoningReplay: true,
        },
        transport,
      );
    case 'chatgpt':
      if (!settings.accountId) {
        throw new ModelError(
          'auth',
          provider,
          'chatgpt: the sign-in names no account. Sign in to ChatGPT again.',
        );
      }
      return new OpenAiResponsesProvider(
        {
          id: provider,
          apiKey,
          baseUrl: at('https://chatgpt.com/backend-api/codex'),
          headers: {
            'chatgpt-account-id': settings.accountId,
            'OpenAI-Beta': 'responses=experimental',
            originator: 'oppenheimer',
          },
          images: true,
          effort: CODEX,
          reasoningReplay: true,
        },
        transport,
      );
    case 'xai':
      return new OpenAiResponsesProvider(
        {
          id: provider,
          apiKey,
          baseUrl: at('https://api.x.ai/v1'),
          images: true,
          effort: GROK,
          reasoningReplay: false,
        },
        transport,
      );
    case 'gemini':
      return new OpenAiChatCompletionsProvider(
        {
          id: provider,
          apiKey,
          baseUrl: at('https://generativelanguage.googleapis.com/v1beta/openai'),
          images: true,
          effort: GEMINI,
        },
        transport,
      );
  }
}
