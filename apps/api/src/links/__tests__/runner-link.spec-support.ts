import { vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { RunnerLink } from '../application/link-registry.port';

/** What a link says of itself, rather than does. */
type LinkFact =
  | 'hostId'
  | 'runId'
  | 'epoch'
  | 'capabilities'
  | 'roundTripMillis'
  | 'attachmentCount';

export type RunnerLinkFake = PortFake<RunnerLink, LinkFact>;

/**
 * A fresh link to one runner, on its first epoch with nothing advertised. A
 * method a spec gives no answer for throws, `send` included: a frame no test
 * planned is a frame the runner would have acted on.
 */
export function runnerLinkFake(answers: Partial<RunnerLink> = {}): RunnerLinkFake {
  const fake = fakeOf<RunnerLink>('RunnerLink');
  return fake.track({
    hostId: answers.hostId ?? testId('host-1'),
    runId: answers.runId ?? 'run-1',
    epoch: answers.epoch ?? 1,
    capabilities: answers.capabilities ?? [],
    roundTripMillis: answers.roundTripMillis,
    attachmentCount: answers.attachmentCount ?? 0,
    send: vi.fn(answers.send ?? fake.unexpected('send')),
    sendBinary: vi.fn(answers.sendBinary ?? fake.unexpected('sendBinary')),
    openAttachment: vi.fn(answers.openAttachment ?? fake.unexpected('openAttachment')),
    closeAttachment: vi.fn(answers.closeAttachment ?? fake.unexpected('closeAttachment')),
    attachment: vi.fn(answers.attachment ?? fake.unexpected('attachment')),
    takeSessionCommand: vi.fn(answers.takeSessionCommand ?? fake.unexpected('takeSessionCommand')),
    close: vi.fn(answers.close ?? fake.unexpected('close')),
  });
}
