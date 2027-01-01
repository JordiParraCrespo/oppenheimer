import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { WorkspaceEventBusPort } from '../application/workspace-event-bus.port';

/**
 * The workspace-events module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type WorkspaceEventBusFake = PortFake<WorkspaceEventBusPort>;

export function workspaceEventBusFake(
  answers: Partial<WorkspaceEventBusPort> = {},
): WorkspaceEventBusFake {
  const fake = fakeOf<WorkspaceEventBusPort>('WorkspaceEventBusPort');
  return fake.track({
    publish: vi.fn(answers.publish ?? fake.unexpected('publish')),
    subscribe: vi.fn(answers.subscribe ?? fake.unexpected('subscribe')),
  });
}
