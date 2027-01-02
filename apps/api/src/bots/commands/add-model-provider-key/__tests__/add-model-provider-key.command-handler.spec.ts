import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  modelProviderCredentialRepositoryFake,
  providerKeySealerFake,
} from '../../../__tests__/bots-ports.spec-support';
import { ModelProviderResolver } from '../../../application/model-access/model-provider.resolver';
import type { ModelProviderCredentialRepositoryPort } from '../../../database/model-provider-credential.repository.port';
import { AddModelProviderKeyCommand } from '../add-model-provider-key.command';
import { AddModelProviderKeyCommandHandler } from '../add-model-provider-key.command-handler';

/**
 * Another key for a provider. What breaks this: the key reaching the
 * repository unsealed; a refused one, for a full provider, ChatGPT, or a
 * server that cannot seal, answered as added.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));

function setup(
  outcome: Awaited<ReturnType<ModelProviderCredentialRepositoryPort['add']>> = 'added',
  configured = true,
) {
  const sealer = providerKeySealerFake({
    isConfigured: () => configured,
    seal: (plaintext) => Buffer.from(`sealed(${plaintext.length})`),
  });
  const credentials = modelProviderCredentialRepositoryFake({ add: async () => outcome });
  const handler = new AddModelProviderKeyCommandHandler(
    new ModelProviderResolver(sealer),
    sealer,
    credentials,
  );
  const run = (provider: string, caller = scope) =>
    handler.execute(
      new AddModelProviderKeyCommand({ scope: caller, provider, apiKey: 'zai-key-abcd' }),
    );
  return { credentials, run };
}

describe('AddModelProviderKeyCommandHandler', () => {
  it('adds the key sealed, with only its last four characters beside it', async () => {
    const { credentials, run } = setup();
    const id = await run('glm');
    const [added] = credentials.add.mock.calls[0];
    expect(added).toMatchObject({
      id,
      organizationId: 'org-1',
      provider: 'glm',
      keyHint: 'abcd',
      updatedByUserId: 'owner-1',
    });
    expect(added.sealedKey.toString()).toBe('sealed(12)');
  });

  it('refuses a provider that holds all the keys it can with BOTS_049', async () => {
    await expect(setup('full').run('glm')).rejects.toMatchObject({ code: 'BOTS_049' });
  });

  it('writes nothing for ChatGPT, for a server with no sealing key, or for a caller with no workspace', async () => {
    const working = setup();
    const unsealed = setup('added', false);
    await expect(working.run('chatgpt')).rejects.toMatchObject({ code: 'BOTS_017' });
    await expect(working.run('glm', emptyScope(testId('owner-1'), null))).rejects.toMatchObject({
      code: 'TENANT_001',
    });
    await expect(unsealed.run('glm')).rejects.toMatchObject({ code: 'BOTS_011' });
    expect(working.credentials.add).not.toHaveBeenCalled();
    expect(unsealed.credentials.add).not.toHaveBeenCalled();
  });
});
