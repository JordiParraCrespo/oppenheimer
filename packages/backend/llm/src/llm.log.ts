import type { LlmConfig } from './llm.types';

/** What the module says once at boot: which provider answers, by its id and model, never its key or URL. */
export type LlmProviderLog =
  | { message: 'No LLM provider configured' }
  | {
      message: 'LLM provider is missing its key or base URL; every call will fall back';
      provider: LlmConfig['provider'];
    }
  | { message: 'LLM provider'; provider: LlmConfig['provider']; defaultModel: string | null };

export function noLlmProviderLog(): LlmProviderLog {
  return { message: 'No LLM provider configured' };
}

export function llmProviderIncompleteLog(config: Pick<LlmConfig, 'provider'>): LlmProviderLog {
  return {
    message: 'LLM provider is missing its key or base URL; every call will fall back',
    provider: config.provider,
  };
}

export function llmProviderLog(config: Pick<LlmConfig, 'provider' | 'model'>): LlmProviderLog {
  return {
    message: 'LLM provider',
    provider: config.provider,
    defaultModel: config.model ?? null,
  };
}
