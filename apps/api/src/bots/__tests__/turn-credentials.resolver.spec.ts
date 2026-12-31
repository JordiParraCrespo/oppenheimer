import type { ModelProvider } from '@oppenheimer/shared';
import { Option } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { TurnCredentialsResolver } from '../application/model-access/turn-credentials.resolver';
import { ModelProviderCredentialEntity } from '../domain/model-access/model-provider-credential.entity';
import { chatgptCredentialResolverFake } from './bots-collaborators.spec-support';
import {
  modelProviderCredentialRepositoryFake,
  providerKeySealerFake,
} from './bots-ports.spec-support';

/**
 * A provider key sealed before `BOTS_PROVIDER_KEY` was replaced. What breaks if
 * this regresses: every turn of the workspace's bots is a 500 that says nothing,
 * even after the owner stored the key again behind the one that no longer opens.
 */
const NOW = new Date('2026-11-29T12:00:00Z');
const PROVIDER: ModelProvider = 'glm';

function key(secret: string): ModelProviderCredentialEntity {
  return ModelProviderCredentialEntity.createNew({
    organizationId: 'org-1',
    provider: PROVIDER,
    sealedKey: Buffer.from(secret),
    keyHint: secret.slice(-4),
    updatedByUserId: 'ana',
  });
}

function spentKey(secret: string): ModelProviderCredentialEntity {
  const stored = key(secret);
  return ModelProviderCredentialEntity.create({
    id: stored.id,
    props: { ...stored.getProps(), spentAt: NOW },
  });
}

function resolverOver(keys: ModelProviderCredentialEntity[], unopenable: string[]) {
  const store = modelProviderCredentialRepositoryFake({
    findForRun: async () => Option(keys[0]),
    findAllForRun: async () => keys,
    markSpent: vi.fn(),
    clearSpent: vi.fn(),
  });
  const sealer = providerKeySealerFake({
    isConfigured: () => true,
    open: (sealed) => {
      if (unopenable.includes(sealed.toString())) throw new Error('Sealed under another key');
      return sealed.toString();
    },
  });
  const resolver = new TurnCredentialsResolver(store, sealer, chatgptCredentialResolverFake());
  return { resolver, store };
}

describe('a provider key sealed under a replaced key', () => {
  it('is BOTS_013, saying to store it again, when the provider has no other', async () => {
    const { resolver } = resolverOver([key('sk-before')], ['sk-before']);

    await expect(resolver.forTurn('org-1', PROVIDER, NOW)).rejects.toMatchObject({
      code: 'BOTS_013',
      detail: expect.stringContaining('Store it again'),
    });
  });

  it('is passed over for the next key that opens', async () => {
    const since = key('sk-since');
    const { resolver } = resolverOver([key('sk-before'), since], ['sk-before']);

    expect(await resolver.forTurn('org-1', PROVIDER, NOW)).toEqual({
      apiKey: 'sk-since',
      keyId: since.id,
    });
  });

  it('is not the key a refusal for credit moves to', async () => {
    const used = key('sk-used');
    const next = key('sk-next');
    const { resolver, store } = resolverOver([used, key('sk-before'), next], ['sk-before']);

    const moved = await resolver.spent(
      'org-1',
      PROVIDER,
      { apiKey: 'sk-used', keyId: used.id },
      NOW,
    );

    expect(moved).toEqual({ apiKey: 'sk-next', keyId: next.id });
    expect(store.markSpent.mock.calls).toEqual([[used, NOW]]);
  });

  it('is marked neither spent nor topped up by a turn that ran on it before', async () => {
    const before = key('sk-before');
    const { resolver, store } = resolverOver([before], ['sk-before']);
    const used = { apiKey: 'sk-before', keyId: before.id };

    expect(await resolver.spent('org-1', PROVIDER, used, NOW)).toBeNull();
    await resolver.worked('org-1', PROVIDER, used);

    expect(store.markSpent).not.toHaveBeenCalled();
    expect(store.clearSpent).not.toHaveBeenCalled();
  });

  /** What breaks this: a goal or a routine calling the exhausted account again instead of waiting. */
  it('is not another key left once the one that opens is spent', async () => {
    const spent = spentKey('sk-used');
    const { resolver } = resolverOver([key('sk-before'), spent], ['sk-before']);
    const { resolver: withNext } = resolverOver(
      [key('sk-before'), key('sk-next'), spent],
      ['sk-before'],
    );

    expect(await resolver.keyLeftAfter('org-1', PROVIDER, 'usage_limit')).toBe(false);
    expect(await withNext.keyLeftAfter('org-1', PROVIDER, 'usage_limit')).toBe(true);
  });
});
