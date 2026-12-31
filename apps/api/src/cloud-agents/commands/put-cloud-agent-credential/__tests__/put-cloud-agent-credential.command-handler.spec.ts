import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  cloudAgentCredentialRepositoryFake,
  cloudAgentProviderFake,
} from '../../../__tests__/cloud-agents-ports.spec-support';
import { CloudAgentResolver } from '../../../application/cloud-agent.resolver';
import type { CloudAgentProvider } from '../../../application/cloud-agent-provider.port';
import { CloudAgentProviderRegistry } from '../../../application/cloud-agent-provider.registry';
import type { CloudAgentCredentialRepositoryPort } from '../../../database/cloud-agent-credential.repository.port';
import { CloudAgentErrors } from '../../../domain/cloud-agents.errors';
import type { KeySealerPort } from '../../../infrastructure/key-sealer.port';
import { PutCloudAgentCredentialCommand } from '../put-cloud-agent-credential.command';
import { PutCloudAgentCredentialCommandHandler } from '../put-cloud-agent-credential.command-handler';

/**
 * Connecting a vendor asks it whose the key is before anything is stored: a
 * key it refuses is never kept, and one it accepts is kept sealed, with the
 * vendor's answer beside it and only its last four characters in the clear.
 */

const scope = emptyScope(testId('user-1'), testId('org-1'));

function setup(identify: CloudAgentProvider['identify'], configured = true) {
  const resolver = new CloudAgentResolver(
    new CloudAgentProviderRegistry([cloudAgentProviderFake({ identify })]),
  );
  const sealer: KeySealerPort = {
    isConfigured: () => configured,
    seal: (plain) => Buffer.from(`sealed:${plain.length}`),
    open: vi.fn(),
  };
  const credentials: Pick<CloudAgentCredentialRepositoryPort, 'put'> = { put: vi.fn() };
  const handler = new PutCloudAgentCredentialCommandHandler(
    resolver,
    sealer,
    cloudAgentCredentialRepositoryFake(credentials),
  );
  return { handler, credentials };
}

const command = () =>
  new PutCloudAgentCredentialCommand({ scope, provider: 'cursor', apiKey: 'crsr_secret_9f3a' });

describe('PutCloudAgentCredentialCommandHandler', () => {
  it('keeps an accepted key sealed, with whose it is and its last four characters', async () => {
    const { handler, credentials } = setup(
      vi.fn().mockResolvedValue({ keyName: 'Laptop', email: 'ana@example.com', accountId: '184' }),
    );

    await handler.execute(command());

    const stored = vi.mocked(credentials.put).mock.calls[0][0];
    expect(stored.sealedKey.toString()).not.toContain('crsr_secret');
    expect(stored).toMatchObject({ keyHint: '9f3a', keyName: 'Laptop', accountId: '184' });
    expect(stored.userId).toBe('user-1');
  });

  // The vendor names the key as long as it likes; the column holds 100, and refuses more.
  it('keeps the first 100 characters of a longer key name', async () => {
    const keyName = `${'a'.repeat(100)}b`;
    const { handler, credentials } = setup(
      vi.fn().mockResolvedValue({ keyName, email: 'ana@example.com', accountId: '184' }),
    );

    await handler.execute(command());

    expect(vi.mocked(credentials.put).mock.calls[0][0].keyName).toBe('a'.repeat(100));
  });

  it('stores nothing when the vendor refuses the key', async () => {
    const { handler, credentials } = setup(
      vi.fn().mockRejectedValue(new AppError(CloudAgentErrors.KEY_REFUSED)),
    );
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'CLOUD_AGENTS_005' });
    expect(credentials.put).not.toHaveBeenCalled();
  });

  it('refuses on a server that cannot seal, before the vendor sees the key', async () => {
    const identify = vi.fn();
    const { handler, credentials } = setup(identify, false);
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'CLOUD_AGENTS_003' });
    expect(identify).not.toHaveBeenCalled();
    expect(credentials.put).not.toHaveBeenCalled();
  });
});
