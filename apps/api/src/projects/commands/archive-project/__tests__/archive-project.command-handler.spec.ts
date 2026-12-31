import type { AccessScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import type { OrganizationId, ProjectId, UserId } from '@oppenheimer/shared';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { expectProjectError, rejectionOf } from '../../../__tests__/project-errors.spec-support';
import {
  type ProjectRepositoryFake,
  projectRepositoryFake,
} from '../../../__tests__/project-repository.spec-support';
import {
  ProjectArchiveUnavailableError,
  ProjectHasOpenSessionsError,
  ProjectNotFoundError,
  ProjectUnassignedFixedError,
} from '../../../application/project-errors.factory';
import { ProjectUsageRegistry } from '../../../application/project-usage.registry';
import { ProjectEntity } from '../../../domain/project.entity';
import { ProjectErrors } from '../../../domain/projects.errors';
import { ArchiveProjectCommand } from '../archive-project.command';
import { ArchiveProjectCommandHandler } from '../archive-project.command-handler';

const NOW = new Date('2026-12-01T10:00:00Z');

/**
 * Archiving fails closed: it asks whoever contributed an answer whether work is still
 * listed in the project and refuses if nothing did, an empty registry rather than a
 * caught exception. The lock that serialises this against creating a session is the
 * repository's; these tests prove the handler asks inside it and reports each outcome.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function project() {
  return ProjectEntity.createNew({
    organizationId: testId('org-acme'),
    name: 'xrp-mobile',
    slug: 'xrp-mobile',
    repositories: [
      {
        installationId: 'installation-1',
        githubRepoId: '42',
        repositoryFullName: 'acme/xrp-mobile',
        baseBranch: 'main',
        isDefault: true,
      },
    ],
  });
}

describe('ArchiveProjectCommandHandler', () => {
  let projects: ProjectRepositoryFake;
  let usage: ProjectUsageRegistry;
  let hasUnresolvedSessions: Mock<(scope: AccessScope, projectId: ProjectId) => Promise<boolean>>;
  let handler: ArchiveProjectCommandHandler;

  beforeEach(() => {
    // The repository's contract is "lock, ask, write": the double honours it by
    // calling the question the handler passed in, so a handler that stopped asking
    // would fail here.
    projects = projectRepositoryFake({
      archiveIfUnused: async (_scope, _id, now, stillInUse) => {
        const entity = project();
        if (await stillInUse()) return { result: 'in-use', project: entity };
        entity.archive(now);
        return { result: 'archived', project: entity };
      },
    });

    hasUnresolvedSessions = vi.fn().mockResolvedValue(false);
    usage = new ProjectUsageRegistry();
    usage.register({ hasUnresolvedSessions });
    handler = new ArchiveProjectCommandHandler(projects, usage, new FakeClock(Time.fromDate(NOW)));
  });

  const command = () => new ArchiveProjectCommand({ scope: SCOPE, projectId: testId('project-1') });

  it('retires a project nothing is still working in', async () => {
    await expect(handler.execute(command())).resolves.toBeUndefined();

    expect(hasUnresolvedSessions).toHaveBeenCalledWith(SCOPE, 'project-1');
    expect(projects.archiveIfUnused).toHaveBeenCalledWith(
      SCOPE,
      'project-1',
      NOW,
      expect.any(Function),
    );
  });

  it('refuses while the project still has open sessions', async () => {
    hasUnresolvedSessions.mockResolvedValue(true);

    const error = await rejectionOf(handler.execute(command()));

    expectProjectError(error, ProjectHasOpenSessionsError, ProjectErrors.HAS_OPEN_SESSIONS, {
      detail: 'Project xrp-mobile still has sessions that are not closed',
    });
  });

  it('refuses when nothing has contributed an answer', async () => {
    // A deployment built without the module that owns sessions.
    handler = new ArchiveProjectCommandHandler(
      projects,
      new ProjectUsageRegistry(),
      new FakeClock(Time.fromDate(NOW)),
    );

    const error = await rejectionOf(handler.execute(command()));

    expectProjectError(error, ProjectArchiveUnavailableError, ProjectErrors.ARCHIVE_UNAVAILABLE, {
      detail: 'Nothing in this deployment can say whether the project still has open sessions',
    });
    expect(projects.archiveIfUnused).not.toHaveBeenCalled();
  });

  it('lets a failure answering the question through rather than reporting it as unavailable', async () => {
    // "Nothing can answer" and "answering broke" are different faults, and only the
    // first is `PROJECTS_003`.
    hasUnresolvedSessions.mockRejectedValue(new Error('the database fell over'));

    await expect(handler.execute(command())).rejects.toThrow('the database fell over');
  });

  it.each([
    // A project the caller cannot see reads as missing.
    [
      'not-found',
      { result: 'not-found' } as const,
      ProjectNotFoundError,
      ProjectErrors.NOT_FOUND,
      'No project with id project-1',
    ],
    [
      'unassigned',
      { result: 'unassigned', project: project() } as const,
      ProjectUnassignedFixedError,
      ProjectErrors.UNASSIGNED_FIXED,
      'Sessions that name no project are listed in Unassigned',
    ],
  ])(
    'reports a %s outcome as its own problem',
    async (_result, outcome, Named, definition, detail) => {
      vi.mocked(projects.archiveIfUnused).mockResolvedValue(outcome);

      const error = await rejectionOf(handler.execute(command()));

      expectProjectError(error, Named, definition, { detail });
    },
  );
});
