import { fakeOf, type PortFake } from '../../../../__tests__/port-fake.spec-support';
import type { SessionPortsPort } from '../application/session-ports.port';

/** `previews`' port, typed: a method nobody gave an answer for fails the test that calls it. */

export type SessionPortsFake = PortFake<SessionPortsPort>;

export function sessionPortsFake(answers: Partial<SessionPortsPort> = {}): SessionPortsFake {
  const fake = fakeOf<SessionPortsPort>('SessionPortsPort');
  return fake.track({
    list: vi.fn(answers.list ?? fake.unexpected('list')),
  });
}
