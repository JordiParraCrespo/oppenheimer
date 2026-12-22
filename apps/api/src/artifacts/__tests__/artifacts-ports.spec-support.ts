import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { ArtifactRepositoryPort } from '../database/artifact.repository.port';

/**
 * The artifacts module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type ArtifactRepositoryFake = PortFake<ArtifactRepositoryPort>;

export function artifactRepositoryFake(
  answers: Partial<ArtifactRepositoryPort> = {},
): ArtifactRepositoryFake {
  const fake = fakeOf<ArtifactRepositoryPort>('ArtifactRepositoryPort');
  return fake.track({
    insertWithin: vi.fn(answers.insertWithin ?? fake.unexpected('insertWithin')),
    revise: vi.fn(answers.revise ?? fake.unexpected('revise')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    findSummaries: vi.fn(answers.findSummaries ?? fake.unexpected('findSummaries')),
    saveShare: vi.fn(answers.saveShare ?? fake.unexpected('saveShare')),
    saveShareApproval: vi.fn(answers.saveShareApproval ?? fake.unexpected('saveShareApproval')),
    saveUnshare: vi.fn(answers.saveUnshare ?? fake.unexpected('saveUnshare')),
    findByShareSlug: vi.fn(answers.findByShareSlug ?? fake.unexpected('findByShareSlug')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    countMade: vi.fn(answers.countMade ?? fake.unexpected('countMade')),
  });
}
