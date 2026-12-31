/**
 * What a workspace's titles and briefs run on, from its choice. What breaks
 * if this regresses: a workspace that chose `off` has its prompts sent to the
 * server's model (the privacy promise of the setting), a chosen provider's
 * credential is ignored and the server's model answers instead, or a
 * provider that cannot be used (no key yet, no sealing key on the server)
 * quietly sends the workspace's prompts to the server's model.
 */

import { type LlmCompletion, LlmService } from '@oppenheimer/backend-llm';
import { botDefaultModel, type UtilityModelSettings } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { botEngineFake } from '../../__tests__/platform-fakes.spec-support';
import type { TurnCredentialsPort } from '../application/model-access/turn-credentials.port';
import { UtilityLlmResolver } from '../application/model-access/utility-llm.resolver';
import type { UtilityModelSettingsRepositoryPort } from '../database/utility-model-settings.repository.port';
import { turnCredentialsFake } from './bots-ports.spec-support';

const NOW = new Date('2026-11-29T12:00:00Z');

/** The server's own model, configured or not; no spec here asks it for words. */
class ServerLlm extends LlmService {
  readonly provider = 'anthropic';
  readonly defaultModel = 'server-model';
  constructor(private readonly configured: boolean) {
    super();
  }
  isConfigured(): boolean {
    return this.configured;
  }
  async complete(): Promise<LlmCompletion> {
    throw new Error("The server's model was asked, and this test did not expect it");
  }
}

function resolverWith(options: {
  choice?: UtilityModelSettings | Error;
  held?: boolean;
  opens?: boolean;
  server?: boolean;
}) {
  const settings: UtilityModelSettingsRepositoryPort = {
    find: vi.fn(async () => {
      if (options.choice instanceof Error) throw options.choice;
      return options.choice ?? { provider: null, model: null };
    }),
    put: vi.fn(),
  };
  const credentials: Pick<TurnCredentialsPort, 'has' | 'forTurn'> = {
    has: vi.fn(async () => options.held ?? false),
    forTurn: vi.fn(async () => {
      if (options.opens === false) throw new Error('ChatGPT is refreshing the sign-in');
      return { apiKey: 'sk-workspace' };
    }),
  };
  const server = new ServerLlm(options.server ?? false);
  const resolver = new UtilityLlmResolver(
    settings,
    turnCredentialsFake(credentials),
    botEngineFake(),
    server,
  );
  return { resolver, server, credentials };
}

describe('UtilityLlmResolver', () => {
  it('runs on the server’s model when the workspace chose nothing', async () => {
    const { resolver, server } = resolverWith({ server: true });
    await expect(resolver.for(testId('org-1'), NOW)).resolves.toEqual({
      llm: server,
      sampling: true,
    });
  });

  it('has no model on automatic when the server has none', async () => {
    const { resolver } = resolverWith({ server: false });
    await expect(resolver.for(testId('org-1'), NOW)).resolves.toBeNull();
  });

  it('runs on the workspace’s own credential at the model it chose, without sampling settings', async () => {
    const { resolver, credentials } = resolverWith({
      choice: { provider: 'anthropic', model: 'claude-haiku-5-5' },
      held: true,
      server: true,
    });
    const utility = await resolver.for(testId('org-1'), NOW);
    expect(utility).toMatchObject({ model: 'claude-haiku-5-5', sampling: false });
    expect(utility?.llm.isConfigured()).toBe(true);
    expect(credentials.forTurn).toHaveBeenCalledWith('org-1', 'anthropic', NOW);
  });

  it('takes the provider’s default for a model its catalog does not list', async () => {
    const { resolver } = resolverWith({
      choice: { provider: 'glm', model: 'retired-model' },
      held: true,
    });
    await expect(resolver.for(testId('org-1'), NOW)).resolves.toMatchObject({
      model: botDefaultModel('glm').id,
    });
  });

  it('sends nothing when the chosen provider cannot be used, even with a server model', async () => {
    const { resolver } = resolverWith({
      choice: { provider: 'openai', model: null },
      held: false,
      server: true,
    });
    await expect(resolver.for(testId('org-1'), NOW)).resolves.toBeNull();
  });

  it('sends nothing when the chosen provider’s credential is there but will not open', async () => {
    const { resolver } = resolverWith({
      choice: { provider: 'chatgpt', model: null },
      held: true,
      opens: false,
      server: true,
    });
    await expect(resolver.for(testId('org-1'), NOW)).resolves.toBeNull();
  });

  it('sends nothing when the workspace chose off, even with a server model', async () => {
    const { resolver } = resolverWith({ choice: { provider: 'off', model: null }, server: true });
    await expect(resolver.for(testId('org-1'), NOW)).resolves.toBeNull();
  });

  it('sends nothing when the choice cannot be read, rather than assume automatic', async () => {
    const { resolver } = resolverWith({ choice: new Error('connection reset'), server: true });
    await expect(resolver.for(testId('org-1'), NOW)).resolves.toBeNull();
  });
});
