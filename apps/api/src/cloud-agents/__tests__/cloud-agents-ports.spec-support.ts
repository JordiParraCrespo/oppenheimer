import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { CloudAgentProvider } from '../application/cloud-agent-provider.port';
import type { CloudRunsPort } from '../application/cloud-runs.port';
import type { CloudAgentCredentialRepositoryPort } from '../database/cloud-agent-credential.repository.port';
import type { CursorCloudAgentsPort } from '../infrastructure/cursor-cloud-agents.port';
import type { KeySealerPort } from '../infrastructure/key-sealer.port';

/**
 * The cloud-agents module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type CloudAgentCredentialRepositoryFake = PortFake<CloudAgentCredentialRepositoryPort>;

export function cloudAgentCredentialRepositoryFake(
  answers: Partial<CloudAgentCredentialRepositoryPort> = {},
): CloudAgentCredentialRepositoryFake {
  const fake = fakeOf<CloudAgentCredentialRepositoryPort>('CloudAgentCredentialRepositoryPort');
  return fake.track({
    findAllOwn: vi.fn(answers.findAllOwn ?? fake.unexpected('findAllOwn')),
    findFor: vi.fn(answers.findFor ?? fake.unexpected('findFor')),
    put: vi.fn(answers.put ?? fake.unexpected('put')),
    deleteOwn: vi.fn(answers.deleteOwn ?? fake.unexpected('deleteOwn')),
  });
}

export type CloudAgentProviderFake = PortFake<CloudAgentProvider, 'id'>;

/** Cursor, the one vendor there is; its grant is whatever the spec answers. */
export function cloudAgentProviderFake(
  answers: Partial<CloudAgentProvider> = {},
): CloudAgentProviderFake {
  const fake = fakeOf<CloudAgentProvider>('CloudAgentProvider');
  return fake.track({
    id: answers.id ?? 'cursor',
    availableFor: vi.fn(answers.availableFor ?? fake.unexpected('availableFor')),
    identify: vi.fn(answers.identify ?? fake.unexpected('identify')),
    grantFor: vi.fn(answers.grantFor ?? fake.unexpected('grantFor')),
    launch: vi.fn(answers.launch ?? fake.unexpected('launch')),
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    read: vi.fn(answers.read ?? fake.unexpected('read')),
    followUp: vi.fn(answers.followUp ?? fake.unexpected('followUp')),
    models: vi.fn(answers.models ?? fake.unexpected('models')),
    repositories: vi.fn(answers.repositories ?? fake.unexpected('repositories')),
  });
}

export type CloudRunsFake = PortFake<CloudRunsPort>;

export function cloudRunsFake(answers: Partial<CloudRunsPort> = {}): CloudRunsFake {
  const fake = fakeOf<CloudRunsPort>('CloudRunsPort');
  return fake.track({
    launch: vi.fn(answers.launch ?? fake.unexpected('launch')),
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    read: vi.fn(answers.read ?? fake.unexpected('read')),
    followUp: vi.fn(answers.followUp ?? fake.unexpected('followUp')),
  });
}

export type CursorCloudAgentsFake = PortFake<CursorCloudAgentsPort>;

export function cursorCloudAgentsFake(
  answers: Partial<CursorCloudAgentsPort> = {},
): CursorCloudAgentsFake {
  const fake = fakeOf<CursorCloudAgentsPort>('CursorCloudAgentsPort');
  return fake.track({
    me: vi.fn(answers.me ?? fake.unexpected('me')),
    launch: vi.fn(answers.launch ?? fake.unexpected('launch')),
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    read: vi.fn(answers.read ?? fake.unexpected('read')),
    followUp: vi.fn(answers.followUp ?? fake.unexpected('followUp')),
    models: vi.fn(answers.models ?? fake.unexpected('models')),
    repositories: vi.fn(answers.repositories ?? fake.unexpected('repositories')),
  });
}

export type KeySealerFake = PortFake<KeySealerPort>;

export function keySealerFake(answers: Partial<KeySealerPort> = {}): KeySealerFake {
  const fake = fakeOf<KeySealerPort>('KeySealerPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    seal: vi.fn(answers.seal ?? fake.unexpected('seal')),
    open: vi.fn(answers.open ?? fake.unexpected('open')),
  });
}
