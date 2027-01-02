import type { AccessScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import type { ProjectRepositoryInputDto } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { expectProjectError, rejectionOf } from '../../../__tests__/project-errors.spec-support';
import {
  type ProjectRepositoryFake,
  projectRepositoryFake,
} from '../../../__tests__/project-repository.spec-support';
import { projectSettingsResolverFake } from '../../../__tests__/projects-collaborators.spec-support';
import {
  ProjectNameReservedError,
  ProjectNotFoundError,
  ProjectUnassignedFixedError,
} from '../../../application/project-errors.factory';
import type { ProjectSettingsResolver } from '../../../application/project-settings.resolver';
import { ProjectEntity } from '../../../domain/project.entity';
import { ProjectErrors } from '../../../domain/projects.errors';
import { UpdateProjectCommand } from '../update-project.command';
import { UpdateProjectCommandHandler } from '../update-project.command-handler';

const NOW = new Date('2026-12-01T10:00:00Z');

const scope: AccessScope = {
  userId: testId('member-1'),
  organizationId: testId('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const XRP = {
  installationId: 'installation-1',
  githubRepoId: '42',
  repositoryFullName: 'acme/xrp-mobile',
  baseBranch: 'main',
  isDefault: true,
};

describe('UpdateProjectCommandHandler', () => {
  let projects: ProjectRepositoryFake;
  let settings: Pick<ProjectSettingsResolver, 'repositories' | 'assertUsableHost'>;
  let handler: UpdateProjectCommandHandler;
  let project: ProjectEntity;

  beforeEach(() => {
    project = ProjectEntity.createNew({
      organizationId: testId('org-acme'),
      name: 'xrp-mobile',
      slug: 'xrp-mobile',
      repositories: [XRP],
    });
    projects = projectRepositoryFake({
      findOneById: async () => Some(project),
      saveSettingsIfActive: async (_scope, entity) => Some(entity),
    });
    settings = {
      repositories: vi.fn(
        async (_scope: AccessScope, inputs: readonly ProjectRepositoryInputDto[]) =>
          inputs.map((input) => ({
            installationId: input.installationId,
            githubRepoId: String(input.githubRepoId),
            repositoryFullName: `acme/repo-${input.githubRepoId}`,
            baseBranch: input.baseBranch,
            isDefault: input.isDefault,
          })),
      ),
      assertUsableHost: vi.fn(async () => undefined),
    };
    handler = new UpdateProjectCommandHandler(
      projects,
      projectSettingsResolverFake(settings),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  const command = (changes: UpdateProjectCommand['changes'] = { name: 'XRP Mobile' }) =>
    new UpdateProjectCommand({ scope, projectId: project.id, changes });

  it('renames the project and saves it through the caller’s scope', async () => {
    await handler.execute(command());

    expect(projects.saveSettingsIfActive).toHaveBeenCalledWith(scope, project);
    expect(project.name).toBe('XRP Mobile');
    expect(project.updatedAt).toEqual(NOW);
  });

  it('refuses a rename to the Unassigned project’s name, and saves nothing', async () => {
    const error = await rejectionOf(handler.execute(command({ name: 'UNASSIGNED' })));

    expect(error).toMatchObject({ code: 'PROJECTS_009' });
    expectProjectError(error, ProjectNameReservedError, ProjectErrors.NAME_RESERVED, {
      detail: '“UNASSIGNED” would list as a second Unassigned project',
    });
    expect(projects.saveSettingsIfActive).not.toHaveBeenCalled();
  });

  it('refuses to rename the Unassigned project itself with PROJECTS_008, and saves nothing', async () => {
    const unassigned = ProjectEntity.create({
      id: testId('project-unassigned'),
      props: {
        organizationId: testId('org-acme'),
        name: 'Unassigned',
        slug: 'unassigned',
        archivedAt: null,
        createdByUserId: null,
        repositories: [],
        defaultHostId: null,
        defaultAgent: null,
        isUnassigned: true,
      },
    });
    vi.mocked(projects.findOneById).mockResolvedValue(Some(unassigned));

    const error = await rejectionOf(
      handler.execute(
        new UpdateProjectCommand({ scope, projectId: unassigned.id, changes: { name: 'Inbox' } }),
      ),
    );

    expect(error).toMatchObject({ code: 'PROJECTS_008' });
    expectProjectError(error, ProjectUnassignedFixedError, ProjectErrors.UNASSIGNED_FIXED, {
      detail: 'The Unassigned project keeps its name',
    });
    expect(projects.saveSettingsIfActive).not.toHaveBeenCalled();
  });

  it('leaves absent fields as they are and clears a default given null', async () => {
    project.configure({ defaultAgent: 'codex', defaultHostId: testId('host-1') }, NOW);

    await handler.execute(command({ defaultAgent: null }));

    expect(projects.saveSettingsIfActive).toHaveBeenCalledWith(scope, project);
    expect(project.defaultAgent).toBeNull();
    expect(project.defaultHostId).toBe('host-1');
    expect(project.repositories).toEqual([XRP]);
    expect(settings.repositories).not.toHaveBeenCalled();
  });

  it('replaces the repositories as a set, resolved live, in the order given', async () => {
    await handler.execute(
      command({
        repositories: [
          {
            installationId: 'installation-1',
            githubRepoId: 7,
            baseBranch: 'dev',
            isDefault: false,
          },
          {
            installationId: 'installation-1',
            githubRepoId: 42,
            baseBranch: 'main',
            isDefault: true,
          },
        ],
      }),
    );

    expect(settings.repositories).toHaveBeenCalledTimes(1);
    expect(project.repositories.map((repository) => repository.githubRepoId)).toEqual(['7', '42']);
    expect(project.repositories[0].repositoryFullName).toBe('acme/repo-7');
  });

  it('checks a default host the caller names', async () => {
    await handler.execute(command({ defaultHostId: testId('host-1') }));

    expect(settings.assertUsableHost).toHaveBeenCalledWith(scope, 'host-1');
  });

  it('loads through the caller’s scope, so another workspace’s project is not found', async () => {
    vi.mocked(projects.findOneById).mockResolvedValue(None);

    const error = await rejectionOf(handler.execute(command()));

    expect(error).toMatchObject({ code: 'PROJECTS_001' });
    expectProjectError(error, ProjectNotFoundError, ProjectErrors.NOT_FOUND, {
      detail: `No project with id ${project.id}`,
    });
    expect(projects.findOneById).toHaveBeenCalledWith(scope, project.id);
    expect(projects.saveSettingsIfActive).not.toHaveBeenCalled();
  });

  it('does not resurrect a project the write found retired', async () => {
    // The targeted update matches nothing, and a save must not report success —
    // nor write a stale `archivedAt` over an archive that landed meanwhile.
    vi.mocked(projects.saveSettingsIfActive).mockResolvedValue(None);

    const error = await rejectionOf(handler.execute(command()));

    expect(error).toMatchObject({ code: 'PROJECTS_001' });
    expectProjectError(error, ProjectNotFoundError, ProjectErrors.NOT_FOUND, {
      detail: `No active project with id ${project.id}`,
    });
  });
});
