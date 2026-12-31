import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { SlackAccountRepositoryPort } from '../database/slack-account.repository.port';
import type { SlackSealerPort } from '../infrastructure/slack-sealer.port';
import type { SlackWebApiPort } from '../infrastructure/slack-web-api.port';

/**
 * The slack module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type SlackSealerFake = PortFake<SlackSealerPort>;

export function slackSealerFake(answers: Partial<SlackSealerPort> = {}): SlackSealerFake {
  const fake = fakeOf<SlackSealerPort>('SlackSealerPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    seal: vi.fn(answers.seal ?? fake.unexpected('seal')),
    open: vi.fn(answers.open ?? fake.unexpected('open')),
  });
}

export type SlackAccountRepositoryFake = PortFake<SlackAccountRepositoryPort>;

export function slackAccountRepositoryFake(
  answers: Partial<SlackAccountRepositoryPort> = {},
): SlackAccountRepositoryFake {
  const fake = fakeOf<SlackAccountRepositoryPort>('SlackAccountRepositoryPort');
  return fake.track({
    findAllOwn: vi.fn(answers.findAllOwn ?? fake.unexpected('findAllOwn')),
    findOwnById: vi.fn(answers.findOwnById ?? fake.unexpected('findOwnById')),
    findOwnByBot: vi.fn(answers.findOwnByBot ?? fake.unexpected('findOwnByBot')),
    findByBotForSystem: vi.fn(answers.findByBotForSystem ?? fake.unexpected('findByBotForSystem')),
    findByIdForSystem: vi.fn(answers.findByIdForSystem ?? fake.unexpected('findByIdForSystem')),
    put: vi.fn(answers.put ?? fake.unexpected('put')),
    saveStatus: vi.fn(answers.saveStatus ?? fake.unexpected('saveStatus')),
    saveOwnerLink: vi.fn(answers.saveOwnerLink ?? fake.unexpected('saveOwnerLink')),
    saveOwner: vi.fn(answers.saveOwner ?? fake.unexpected('saveOwner')),
    publish: vi.fn(answers.publish ?? fake.unexpected('publish')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    findOwnPage: vi.fn(answers.findOwnPage ?? fake.unexpected('findOwnPage')),
  });
}

export type SlackWebApiFake = PortFake<SlackWebApiPort>;

export function slackWebApiFake(answers: Partial<SlackWebApiPort> = {}): SlackWebApiFake {
  const fake = fakeOf<SlackWebApiPort>('SlackWebApiPort');
  return fake.track({
    identify: vi.fn(answers.identify ?? fake.unexpected('identify')),
    post: vi.fn(answers.post ?? fake.unexpected('post')),
    userName: vi.fn(answers.userName ?? fake.unexpected('userName')),
    react: vi.fn(answers.react ?? fake.unexpected('react')),
    download: vi.fn(answers.download ?? fake.unexpected('download')),
    channel: vi.fn(answers.channel ?? fake.unexpected('channel')),
  });
}
