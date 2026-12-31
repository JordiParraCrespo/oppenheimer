import { Duration, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { ChatgptCredentialResolver } from '../application/model-access/chatgpt-credential.resolver';
import {
  chatgptSecretOf,
  chatgptTokensOf,
} from '../application/model-access/chatgpt-sign-in.factory';
import type { ModelProviderCredentialRepositoryPort } from '../database/model-provider-credential.repository.port';
import { ModelProviderCredentialEntity } from '../domain/model-access/model-provider-credential.entity';
import {
  type ChatgptAuthPort,
  ChatgptAuthRefusedError,
  type ChatgptTokens,
} from '../infrastructure/chatgpt-auth.port';
import type { ProviderKeySealerPort } from '../infrastructure/provider-key-sealer.port';
import { chatgptAuthFake, modelProviderCredentialRepositoryFake } from './bots-ports.spec-support';

/**
 * A workspace's ChatGPT sign-in as a turn reads it: a fresh token is used as
 * stored; one about to lapse is refreshed and the new tokens written only over
 * the secret that was read; a refresh ChatGPT refuses removes the sign-in and
 * fails the turn with BOTS_013, unless a newer sign-in already replaced it.
 * Turns on one replica share one refresh; a refresh held by another replica
 * fails the turn at once with BOTS_021, unless its token already landed.
 */
const organizationId = newId<OrganizationId>();
const now = new Date('2026-10-15T12:00:00.000Z');
const sealer: ProviderKeySealerPort = {
  isConfigured: () => true,
  seal: (plaintext) => Buffer.from(plaintext),
  open: (sealed) => sealed.toString(),
};

const tokensExpiringIn = (span: Duration, tag = 'a'): ChatgptTokens => ({
  accessToken: `access-${tag}`,
  refreshToken: `refresh-${tag}`,
  expiresAt: Time.fromDate(now).add(span).toDate(),
  accountId: `account-${tag}`,
});

const credentialOf = (tokens: ChatgptTokens) =>
  ModelProviderCredentialEntity.createNew({
    organizationId,
    provider: 'chatgpt',
    sealedKey: sealer.seal(chatgptSecretOf(tokens)),
    keyHint: tokens.accountId.slice(-4),
    updatedByUserId: newId(),
  });

function setup(
  stored: ChatgptTokens[],
  refresh: () => Promise<ChatgptTokens>,
  rotated = true,
  locked = false,
) {
  const reads = stored.map(credentialOf);
  const credentials: Pick<
    ModelProviderCredentialRepositoryPort,
    'findForRun' | 'put' | 'replaceSecretIfUnchanged' | 'deleteIfUnchanged'
  > = {
    findForRun: vi.fn(async () => {
      const next = reads.length > 1 ? reads.shift() : reads[0];
      return next ? Some(next) : None;
    }),
    put: vi.fn(),
    replaceSecretIfUnchanged: vi.fn(async () => rotated),
    deleteIfUnchanged: vi.fn(async () => rotated),
  };
  const auth: Pick<ChatgptAuthPort, 'refresh'> = { refresh: vi.fn(refresh) };
  const cache = memoryCacheFake();
  cache.setIfAbsent.mockResolvedValue(!locked);
  const resolver = new ChatgptCredentialResolver(
    chatgptAuthFake(auth),
    sealer,
    modelProviderCredentialRepositoryFake(credentials),
    cache,
  );
  return { resolver, credentials, auth, cache };
}

describe('ChatgptCredentialResolver.connect', () => {
  // What breaks this: the end of a live token stored and shown as the hint.
  it('stores the sign-in sealed, with the end of its account id', async () => {
    const tokens = tokensExpiringIn(Duration.hours(1));
    const { resolver, credentials } = setup([], async () => tokens);
    await resolver.connect(organizationId, newId(), tokens);
    const [[kept]] = vi.mocked(credentials.put).mock.calls;
    expect(chatgptTokensOf(sealer.open(kept.sealedKey))).toEqual(tokens);
    expect(kept.keyHint).toBe('nt-a');
  });
});

describe('ChatgptCredentialResolver.turnCredential', () => {
  it('uses a token with time left as it is stored, without refreshing', async () => {
    const { resolver, auth } = setup([tokensExpiringIn(Duration.hours(1))], async () => {
      throw new Error('not called');
    });
    await expect(resolver.turnCredential(organizationId, now)).resolves.toEqual({
      apiKey: 'access-a',
      accountId: 'account-a',
    });
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it('refreshes a token about to lapse and writes the new one over the secret it read', async () => {
    const fresh = tokensExpiringIn(Duration.days(10), 'b');
    const { resolver, auth, credentials, cache } = setup(
      [tokensExpiringIn(Duration.minutes(1))],
      async () => fresh,
    );
    await expect(resolver.turnCredential(organizationId, now)).resolves.toEqual({
      apiKey: 'access-b',
      accountId: 'account-b',
    });
    expect(auth.refresh).toHaveBeenCalledWith('refresh-a');
    const [read, sealedKey, keyHint] = vi.mocked(credentials.replaceSecretIfUnchanged).mock
      .calls[0];
    expect(chatgptTokensOf(sealer.open(read.sealedKey))?.refreshToken).toBe('refresh-a');
    expect(chatgptTokensOf(sealer.open(sealedKey))).toEqual(fresh);
    expect(keyHint).toBe('nt-b');
    const [[lock, holder]] = vi.mocked(cache.setIfAbsent).mock.calls;
    expect(lock).toBe(`bots:chatgpt:refresh:${organizationId}`);
    expect(cache.delIfEqual).toHaveBeenCalledWith(lock, holder);
  });

  it('runs on the sign-in that replaced it when its own rotation lost', async () => {
    const replaced = tokensExpiringIn(Duration.days(10), 'c');
    const { resolver } = setup(
      [tokensExpiringIn(Duration.minutes(1)), tokensExpiringIn(Duration.minutes(1)), replaced],
      async () => tokensExpiringIn(Duration.days(10), 'b'),
      false,
    );
    await expect(resolver.turnCredential(organizationId, now)).resolves.toEqual({
      apiKey: 'access-c',
      accountId: 'account-c',
    });
  });

  it('removes a sign-in ChatGPT refuses to refresh and fails the turn with BOTS_013', async () => {
    const { resolver, credentials } = setup([tokensExpiringIn(Duration.minutes(1))], async () => {
      throw new ChatgptAuthRefusedError('/oauth/token answered 401');
    });
    await expect(resolver.turnCredential(organizationId, now)).rejects.toMatchObject({
      code: 'BOTS_013',
    });
    expect(credentials.deleteIfUnchanged).toHaveBeenCalledTimes(1);
    expect(credentials.replaceSecretIfUnchanged).not.toHaveBeenCalled();
  });

  it('keeps a failed refresh that was not a refusal from removing the sign-in', async () => {
    const { resolver, credentials } = setup([tokensExpiringIn(Duration.minutes(1))], async () => {
      throw new Error('socket hang up');
    });
    await expect(resolver.turnCredential(organizationId, now)).rejects.toThrow('socket hang up');
    expect(credentials.deleteIfUnchanged).not.toHaveBeenCalled();
  });

  it('fails with BOTS_013 when the workspace has no ChatGPT sign-in', async () => {
    const { resolver } = setup([], async () => tokensExpiringIn(Duration.ZERO));
    await expect(resolver.turnCredential(organizationId, now)).rejects.toMatchObject({
      code: 'BOTS_013',
    });
  });

  it('shares one refresh among the turns on this replica that need it at once', async () => {
    let finish: (tokens: ChatgptTokens) => void = () => {};
    const { resolver, auth } = setup(
      [tokensExpiringIn(Duration.minutes(1))],
      () => new Promise<ChatgptTokens>((resolve) => (finish = resolve)),
    );
    const first = resolver.turnCredential(organizationId, now);
    const second = resolver.turnCredential(organizationId, now);
    await vi.waitFor(() => expect(auth.refresh).toHaveBeenCalledTimes(1));
    finish(tokensExpiringIn(Duration.days(10), 'b'));
    await expect(Promise.all([first, second])).resolves.toEqual([
      { apiKey: 'access-b', accountId: 'account-b' },
      { apiKey: 'access-b', accountId: 'account-b' },
    ]);
    expect(auth.refresh).toHaveBeenCalledTimes(1);
  });

  it('fails at once with BOTS_021 while another replica holds the refresh, without refreshing', async () => {
    const { resolver, auth } = setup(
      [tokensExpiringIn(Duration.minutes(1))],
      async () => tokensExpiringIn(Duration.ZERO),
      true,
      true,
    );
    await expect(resolver.turnCredential(organizationId, now)).rejects.toMatchObject({
      code: 'BOTS_021',
    });
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it("runs on the token another replica's refresh already stored", async () => {
    const { resolver, auth } = setup(
      [tokensExpiringIn(Duration.minutes(1)), tokensExpiringIn(Duration.days(10), 'c')],
      async () => tokensExpiringIn(Duration.ZERO),
      true,
      true,
    );
    await expect(resolver.turnCredential(organizationId, now)).resolves.toEqual({
      apiKey: 'access-c',
      accountId: 'account-c',
    });
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it('spends no refresh when another replica finished one between the read and the lock', async () => {
    const { resolver, auth, cache } = setup(
      [tokensExpiringIn(Duration.minutes(1)), tokensExpiringIn(Duration.days(10), 'c')],
      async () => tokensExpiringIn(Duration.ZERO),
    );
    await expect(resolver.turnCredential(organizationId, now)).resolves.toEqual({
      apiKey: 'access-c',
      accountId: 'account-c',
    });
    expect(auth.refresh).not.toHaveBeenCalled();
    expect(cache.delIfEqual).toHaveBeenCalledTimes(1);
  });

  it('keeps a finished refresh when its lock cannot be freed', async () => {
    const { resolver, cache } = setup([tokensExpiringIn(Duration.minutes(1))], async () =>
      tokensExpiringIn(Duration.days(10), 'b'),
    );
    vi.mocked(cache.delIfEqual).mockRejectedValueOnce(new Error('Command timed out'));
    await expect(resolver.turnCredential(organizationId, now)).resolves.toEqual({
      apiKey: 'access-b',
      accountId: 'account-b',
    });
  });
});
