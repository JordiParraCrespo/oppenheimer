import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  modelProviderCredentialRepositoryFake,
  providerKeySealerFake,
} from '../../../__tests__/bots-ports.spec-support';
import { ModelProviderResolver } from '../../../application/model-access/model-provider.resolver';
import { ReplaceModelProviderKeyCommand } from '../replace-model-provider-key.command';
import { ReplaceModelProviderKeyCommandHandler } from '../replace-model-provider-key.command-handler';

/**
 * One of a provider's keys replaced in its place. What breaks this: the new
 * key stored unsealed; a key the workspace does not have answered as replaced,
 * so calls go on with the old one.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));

function setup(replaced = true) {
  const sealer = providerKeySealerFake({
    isConfigured: () => true,
    seal: (plaintext) => Buffer.from(`sealed(${plaintext.length})`),
  });
  const credentials = modelProviderCredentialRepositoryFake({ replaceKey: async () => replaced });
  const handler = new ReplaceModelProviderKeyCommandHandler(
    new ModelProviderResolver(sealer),
    sealer,
    credentials,
  );
  const run = (provider: string) =>
    handler.execute(
      new ReplaceModelProviderKeyCommand({
        scope,
        provider,
        keyId: 'key-1',
        apiKey: 'zai-key-wxyz',
      }),
    );
  return { credentials, run };
}

describe('ReplaceModelProviderKeyCommandHandler', () => {
  it('replaces that key in the caller’s scope, sealed, with the new key’s last four characters', async () => {
    const { credentials, run } = setup();
    expect(await run('glm')).toBe('key-1');
    expect(credentials.replaceKey).toHaveBeenCalledWith(
      scope,
      'glm',
      'key-1',
      Buffer.from('sealed(12)'),
      'wxyz',
    );
  });

  it('refuses a key the workspace does not have for that provider with BOTS_050', async () => {
    await expect(setup(false).run('glm')).rejects.toMatchObject({ code: 'BOTS_050' });
  });

  it('refuses ChatGPT, which signs in instead, with BOTS_017, and writes nothing', async () => {
    const { credentials, run } = setup();
    await expect(run('chatgpt')).rejects.toMatchObject({ code: 'BOTS_017' });
    expect(credentials.replaceKey).not.toHaveBeenCalled();
  });
});
