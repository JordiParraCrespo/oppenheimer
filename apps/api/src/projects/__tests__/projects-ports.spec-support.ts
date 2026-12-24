import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { ProjectLookupPort } from '../application/project-lookup.port';

/**
 * The projects module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type ProjectLookupFake = PortFake<ProjectLookupPort>;

export function projectLookupFake(answers: Partial<ProjectLookupPort> = {}): ProjectLookupFake {
  const fake = fakeOf<ProjectLookupPort>('ProjectLookupPort');
  return fake.track({
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    unassigned: vi.fn(answers.unassigned ?? fake.unexpected('unassigned')),
  });
}
