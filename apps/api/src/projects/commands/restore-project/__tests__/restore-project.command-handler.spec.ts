import { FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { expectProjectError, rejectionOf } from '../../../__tests__/project-errors.spec-support';
import { projectRepositoryFake } from '../../../__tests__/project-repository.spec-support';
import { ProjectNotFoundError } from '../../../application/project-errors.factory';
import type { RestoreOutcome } from '../../../database/project.repository.port';
import { ProjectEntity } from '../../../domain/project.entity';
import { ProjectErrors } from '../../../domain/projects.errors';
import { RestoreProjectCommand } from '../restore-project.command';
import { RestoreProjectCommandHandler } from '../restore-project.command-handler';

const NOW = new Date('2026-12-01T10:00:00Z');

/**
 * Restoring answers the project whether it was archived or already active, so
 * a retry is not a conflict, and a project the caller's scope does not reach
 * is not found. The lock and the write are the repository's
 * (`projects.integration.spec.ts`).
 */
const SCOPE = {
  userId: 'user-1',
  organizationId: 'org-acme',
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const project = () =>
  ProjectEntity.createNew({
    organizationId: 'org-acme',
    name: 'local SEO',
    slug: 'local-seo',
    repositories: [],
  });

function handlerAnswering(outcome: RestoreOutcome) {
  const projects = projectRepositoryFake({ restoreIfArchived: async () => outcome });
  return {
    projects,
    handler: new RestoreProjectCommandHandler(projects, new FakeClock(Time.fromDate(NOW))),
  };
}

describe('RestoreProjectCommandHandler', () => {
  it.each([
    ['restored', true],
    ['active', false],
  ] as const)(
    'answers the project when it is %s, and whether it restored it',
    async (result, restored) => {
      const found = project();
      const { projects, handler } = handlerAnswering({ result, project: found });

      const answer = await handler.execute(
        new RestoreProjectCommand({ scope: SCOPE, projectId: found.id }),
      );

      expect(answer).toEqual({ project: found, restored });
      expect(projects.restoreIfArchived).toHaveBeenCalledWith(SCOPE, found.id, NOW);
    },
  );

  it('refuses a project the scope does not reach with PROJECTS_001', async () => {
    const { handler } = handlerAnswering({ result: 'not-found' });

    const error = await rejectionOf(
      handler.execute(new RestoreProjectCommand({ scope: SCOPE, projectId: 'p-1' })),
    );

    expect(error).toMatchObject({ code: 'PROJECTS_001' });
    expectProjectError(error, ProjectNotFoundError, ProjectErrors.NOT_FOUND, {
      detail: 'No project with id p-1',
    });
  });
});
