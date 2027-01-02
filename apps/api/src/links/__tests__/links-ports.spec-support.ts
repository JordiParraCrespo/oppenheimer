import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { LinkRegistryPort } from '../application/link-registry.port';
import type { LinkRepliesPort } from '../application/link-replies.port';
import type { LinkStreamsPort } from '../application/link-streams.port';
import type { ParkedFilePort } from '../application/parked-file.port';
import type { StagedFileReaderPort } from '../application/staged-file-reader.port';

/**
 * The links module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type LinkRegistryFake = PortFake<LinkRegistryPort>;

export function linkRegistryFake(answers: Partial<LinkRegistryPort> = {}): LinkRegistryFake {
  const fake = fakeOf<LinkRegistryPort>('LinkRegistryPort');
  return fake.track({
    register: vi.fn(answers.register ?? fake.unexpected('register')),
    unregister: vi.fn(answers.unregister ?? fake.unexpected('unregister')),
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    nextEpoch: vi.fn(answers.nextEpoch ?? fake.unexpected('nextEpoch')),
  });
}

export type LinkRepliesFake = PortFake<LinkRepliesPort>;

export function linkRepliesFake(answers: Partial<LinkRepliesPort> = {}): LinkRepliesFake {
  const fake = fakeOf<LinkRepliesPort>('LinkRepliesPort');
  return fake.track({
    expect: vi.fn(answers.expect ?? fake.unexpected('expect')),
    settle: vi.fn(answers.settle ?? fake.unexpected('settle')),
  });
}

export type LinkStreamsFake = PortFake<LinkStreamsPort>;

export function linkStreamsFake(answers: Partial<LinkStreamsPort> = {}): LinkStreamsFake {
  const fake = fakeOf<LinkStreamsPort>('LinkStreamsPort');
  return fake.track({
    open: vi.fn(answers.open ?? fake.unexpected('open')),
    deliver: vi.fn(answers.deliver ?? fake.unexpected('deliver')),
  });
}

export type ParkedFileFake = PortFake<ParkedFilePort>;

export function parkedFileFake(answers: Partial<ParkedFilePort> = {}): ParkedFileFake {
  const fake = fakeOf<ParkedFilePort>('ParkedFilePort');
  return fake.track({
    park: vi.fn(answers.park ?? fake.unexpected('park')),
    stage: vi.fn(answers.stage ?? fake.unexpected('stage')),
    claim: vi.fn(answers.claim ?? fake.unexpected('claim')),
    collect: vi.fn(answers.collect ?? fake.unexpected('collect')),
  });
}

export type StagedFileReaderFake = PortFake<StagedFileReaderPort>;

export function stagedFileReaderFake(
  answers: Partial<StagedFileReaderPort> = {},
): StagedFileReaderFake {
  const fake = fakeOf<StagedFileReaderPort>('StagedFileReaderPort');
  return fake.track({
    readStaged: vi.fn(answers.readStaged ?? fake.unexpected('readStaged')),
  });
}
