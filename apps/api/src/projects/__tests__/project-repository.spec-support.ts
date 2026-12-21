import { type Mock, vi } from 'vitest';
import type { ProjectRepositoryPort } from '../database/project.repository.port';

/**
 * A `ProjectRepositoryPort` whose every method is a `vi.fn` of that method's own
 * signature, so a spec reads its calls and steers its answers without a cast.
 */
export type ProjectRepositoryFake = {
  [K in keyof ProjectRepositoryPort]: Mock<ProjectRepositoryPort[K]>;
};

/**
 * A fresh fake for one test. Only the methods a spec passes answer; any other
 * throws, naming the method, so a handler that starts reaching the repository
 * somewhere new fails its spec instead of reading `undefined`. The return type
 * names every method of the port, so a method added there does not compile here
 * until it is listed.
 */
export function projectRepositoryFake(
  answers: Partial<ProjectRepositoryPort> = {},
): ProjectRepositoryFake {
  return {
    insert: vi.fn(answers.insert ?? unexpected('insert')),
    saveSettingsIfActive: vi.fn(answers.saveSettingsIfActive ?? unexpected('saveSettingsIfActive')),
    archiveIfUnused: vi.fn(answers.archiveIfUnused ?? unexpected('archiveIfUnused')),
    restoreIfArchived: vi.fn(answers.restoreIfArchived ?? unexpected('restoreIfArchived')),
    findPage: vi.fn(answers.findPage ?? unexpected('findPage')),
    findOneById: vi.fn(answers.findOneById ?? unexpected('findOneById')),
    findUnassigned: vi.fn(answers.findUnassigned ?? unexpected('findUnassigned')),
    provisionUnassigned: vi.fn(answers.provisionUnassigned ?? unexpected('provisionUnassigned')),
    eraseWorkspace: vi.fn(answers.eraseWorkspace ?? unexpected('eraseWorkspace')),
  };
}

function unexpected(method: keyof ProjectRepositoryPort) {
  return (): never => {
    throw new Error(`ProjectRepositoryPort.${method} was called, and this test did not expect it`);
  };
}
