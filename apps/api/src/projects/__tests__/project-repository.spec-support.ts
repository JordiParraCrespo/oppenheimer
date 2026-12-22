import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { ProjectRepositoryPort } from '../database/project.repository.port';

/**
 * A `ProjectRepositoryPort` whose every method is a `vi.fn` of that method's own
 * signature, so a spec reads its calls and steers its answers without a cast.
 */
export type ProjectRepositoryFake = PortFake<ProjectRepositoryPort>;

/**
 * A fresh fake for one test. Only the methods a spec passes answer; any other
 * throws, naming the method, so a handler that starts reaching the repository
 * somewhere new fails its spec instead of reading `undefined`.
 */
export function projectRepositoryFake(
  answers: Partial<ProjectRepositoryPort> = {},
): ProjectRepositoryFake {
  const fake = fakeOf<ProjectRepositoryPort>('ProjectRepositoryPort');
  return fake.track({
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    saveSettingsIfActive: vi.fn(
      answers.saveSettingsIfActive ?? fake.unexpected('saveSettingsIfActive'),
    ),
    archiveIfUnused: vi.fn(answers.archiveIfUnused ?? fake.unexpected('archiveIfUnused')),
    restoreIfArchived: vi.fn(answers.restoreIfArchived ?? fake.unexpected('restoreIfArchived')),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findUnassigned: vi.fn(answers.findUnassigned ?? fake.unexpected('findUnassigned')),
    provisionUnassigned: vi.fn(
      answers.provisionUnassigned ?? fake.unexpected('provisionUnassigned'),
    ),
    eraseWorkspace: vi.fn(answers.eraseWorkspace ?? fake.unexpected('eraseWorkspace')),
  });
}
