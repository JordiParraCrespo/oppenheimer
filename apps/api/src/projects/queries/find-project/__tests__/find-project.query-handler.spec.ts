import type { AccessScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { expectProjectError, rejectionOf } from '../../../__tests__/project-errors.spec-support';
import { projectRepositoryFake } from '../../../__tests__/project-repository.spec-support';
import { ProjectNotFoundError } from '../../../application/project-errors.factory';
import { ProjectEntity } from '../../../domain/project.entity';
import { ProjectErrors } from '../../../domain/projects.errors';
import { FindProjectQuery } from '../find-project.query';
import { FindProjectQueryHandler } from '../find-project.query-handler';

/**
 * Reading one project goes through the caller's scope, so a project in another
 * workspace, or none at all, is the same `PROJECTS_001` problem the console
 * already reads. The scoping itself is the repository's (`project-scoping.spec.ts`).
 */

const SCOPE: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

describe('FindProjectQueryHandler', () => {
  it('answers the project the scope can see', async () => {
    const atlas = ProjectEntity.createNew({
      organizationId: testId('org-acme'),
      name: 'Atlas',
      slug: 'atlas',
      repositories: [],
    });
    const projects = projectRepositoryFake({ findOneById: async () => Some(atlas) });

    const found = await new FindProjectQueryHandler(projects).execute(
      new FindProjectQuery({ scope: SCOPE, projectId: atlas.id }),
    );

    expect(found).toBe(atlas);
    expect(projects.findOneById).toHaveBeenCalledWith(SCOPE, atlas.id);
  });

  it('answers PROJECTS_001 for a project the scope does not reach', async () => {
    const projects = projectRepositoryFake({ findOneById: async () => None });

    const error = await rejectionOf(
      new FindProjectQueryHandler(projects).execute(
        new FindProjectQuery({ scope: SCOPE, projectId: testId('project-9') }),
      ),
    );

    expect(error).toMatchObject({ code: 'PROJECTS_001' });
    expectProjectError(error, ProjectNotFoundError, ProjectErrors.NOT_FOUND, {
      detail: 'No project with id project-9',
    });
  });
});
