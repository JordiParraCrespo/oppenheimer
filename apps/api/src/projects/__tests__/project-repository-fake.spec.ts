import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import type { ProjectRepositoryPort } from '../database/project.repository.port';
import { ProjectEntity } from '../domain/project.entity';
import {
  type ProjectRepositoryFake,
  projectRepositoryFake,
} from './project-repository.spec-support';

const NOW = new Date('2026-12-01T10:00:00Z');

/**
 * The fake the project command specs build their handlers over. It is what makes
 * those specs fail when a handler reaches the repository somewhere they did not
 * plan for, so its three promises are held here: an unplanned call throws and
 * names the method, every method of the port is on it, and no two tests share one.
 */
const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

describe('projectRepositoryFake', () => {
  it('throws, naming the method, on a call the test did not plan for', async () => {
    const projects = projectRepositoryFake({
      restoreIfArchived: async () => ({ result: 'not-found' }),
    });

    await expect(projects.restoreIfArchived(SCOPE, testId('p-1'), NOW)).resolves.toEqual({
      result: 'not-found',
    });
    expect(() => projects.findOneById(SCOPE, 'p-1')).toThrow(
      'ProjectRepositoryPort.findOneById was called, and this test did not expect it',
    );
    expect(projects.findOneById).toHaveBeenCalledWith(SCOPE, 'p-1');
  });

  it('builds a fake of its own for each call, so no test sees another’s calls or answers', async () => {
    const first = projectRepositoryFake({ insert: async () => 'inserted' });
    const second = projectRepositoryFake({ insert: async () => 'slug-taken' });
    const entity = ProjectEntity.createNew({
      organizationId: testId('org-acme'),
      name: 'xrp-mobile',
      slug: 'xrp-mobile',
      repositories: [],
    });

    await first.insert(entity);
    first.insert.mockResolvedValue('slug-taken');

    expect(second.insert).not.toHaveBeenCalled();
    await expect(
      projectRepositoryFake({ insert: async () => 'inserted' }).insert(entity),
    ).resolves.toBe('inserted');
  });

  it('carries every method of the port, and only those', () => {
    // A method added to the port and not to the fake fails to compile in the
    // fake's return type; this is the same claim, checked at run time too.
    expectTypeOf<keyof ProjectRepositoryFake>().toEqualTypeOf<keyof ProjectRepositoryPort>();
    expectTypeOf(projectRepositoryFake()).toExtend<ProjectRepositoryPort>();
    expect(Object.keys(projectRepositoryFake()).sort()).toEqual(
      [
        'archiveIfUnused',
        'eraseWorkspace',
        'findOneById',
        'findPage',
        'findUnassigned',
        'insert',
        'provisionUnassigned',
        'restoreIfArchived',
        'saveSettingsIfActive',
      ].sort(),
    );
  });
});
