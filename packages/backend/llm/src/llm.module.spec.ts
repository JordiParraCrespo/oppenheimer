import { type FactoryProvider, Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LlmModule } from './llm.module';
import type { LlmConfig } from './llm.types';

/**
 * What the module says at boot of the provider it bound: one line, a warning
 * when every call will fall back. What breaks this: the key or the base URL
 * (which can carry one) in the line, or a misconfigured provider said quietly.
 */
describe('what LlmModule logs at boot', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each<[string, LlmConfig, 'log' | 'warn', object]>([
    ['no provider', { provider: 'none' }, 'log', { message: 'No LLM provider configured' }],
    [
      'a provider without its key',
      { provider: 'openrouter', model: 'm-1' },
      'warn',
      {
        message: 'LLM provider is missing its key or base URL; every call will fall back',
        provider: 'openrouter',
      },
    ],
    [
      'a provider ready to answer',
      { provider: 'openrouter', apiKey: 'sk-secret', model: 'm-1' },
      'log',
      { message: 'LLM provider', provider: 'openrouter', defaultModel: 'm-1' },
    ],
  ])('says one line for %s', async (_name, config, level, record) => {
    const spies = {
      log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
      warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    };
    const [provider] = LlmModule.forRoot(config).providers as [FactoryProvider];

    await provider.useFactory();

    expect(spies[level].mock.calls).toStrictEqual([[record]]);
    expect(spies[level === 'log' ? 'warn' : 'log']).not.toHaveBeenCalled();
  });
});
