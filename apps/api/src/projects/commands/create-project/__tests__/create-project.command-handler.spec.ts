import type { AccessScope } from '@oppenheimer/backend-authz';
import type { HostId, ProjectRepositoryInputDto } from '@oppenheimer/shared';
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
  ProjectSlugUnavailableError,
} from '../../../application/project-errors.factory';
import type { ProjectSettingsResolver } from '../../../application/project-settings.resolver';
import { ProjectErrors } from '../../../domain/projects.errors';
import { CreateProjectCommand } from '../create-project.command';
import { CreateProjectCommandHandler } from '../create-project.command-handler';

const scope = (overrides: Partial<AccessScope> = {}): AccessScope => ({
  userId: testId('member-1'),
  organizationId: testId('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
  ...overrides,
});

const INPUT = {
  name: 'Client sites',
  repositories: [
    { installationId: 'installation-1', githubRepoId: 7, baseBranch: 'main', isDefault: true },
    { installationId: 'installation-1', githubRepoId: 42, baseBranch: 'dev', isDefault: false },
  ],
  defaultHostId: testId<HostId>('host-1'),
  defaultAgent: 'claude-code' as const,
};

describe('CreateProjectCommandHandler', () => {
  let taken: Set<string>;
  let projects: ProjectRepositoryFake;
  let settings: Pick<ProjectSettingsResolver, 'repositories' | 'assertUsableHost'>;
  let handler: CreateProjectCommandHandler;

  beforeEach(() => {
    taken = new Set();
    projects = projectRepositoryFake({
      insert: async (entity) => {
        if (taken.has(entity.slug)) return 'slug-taken';
        taken.add(entity.slug);
        return 'inserted';
      },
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
    handler = new CreateProjectCommandHandler(projects, projectSettingsResolverFake(settings));
  });

  /** The project of the last insert, the one that landed. */
  const inserted = () => {
    const last = vi.mocked(projects.insert).mock.lastCall;
    if (!last) throw new Error('no project was inserted');
    return last[0];
  };

  it('creates the project with its repositories and defaults', async () => {
    const id = await handler.execute(new CreateProjectCommand({ scope: scope(), input: INPUT }));

    const project = inserted();
    expect(id).toBe(project.id);
    expect(project.name).toBe('Client sites');
    expect(project.slug).toBe('client-sites');
    expect(project.organizationId).toBe('org-acme');
    expect(project.createdByUserId).toBe('member-1');
    expect(project.defaultHostId).toBe('host-1');
    expect(project.defaultAgent).toBe('claude-code');
    expect(project.repositories.map((repository) => repository.githubRepoId)).toEqual(['7', '42']);
    expect(settings.assertUsableHost).toHaveBeenCalledWith(scope(), 'host-1');
  });

  it('takes the id-suffixed slug when the plain one is held', async () => {
    taken.add('client-sites');

    const id = await handler.execute(new CreateProjectCommand({ scope: scope(), input: INPUT }));

    // Derived from the row itself, so it can be read back to the project.
    expect(inserted().slug).toBe(`client-sites-${id.replace(/-/g, '').slice(0, 8)}`);
  });

  it('refuses when the caller has no active workspace', async () => {
    await expect(
      handler.execute(
        new CreateProjectCommand({ scope: scope({ organizationId: null }), input: INPUT }),
      ),
    ).rejects.toMatchObject({ code: 'TENANT_001' });
    expect(projects.insert).not.toHaveBeenCalled();
  });

  it('refuses the Unassigned project’s name, which would list as a second one', async () => {
    const error = await rejectionOf(
      handler.execute(
        new CreateProjectCommand({ scope: scope(), input: { ...INPUT, name: 'unassigned ' } }),
      ),
    );

    expectProjectError(error, ProjectNameReservedError, ProjectErrors.NAME_RESERVED, {
      detail: '“unassigned ” would list as a second Unassigned project',
    });
    expect(projects.insert).not.toHaveBeenCalled();
  });

  it('reports a name whose every slug is taken rather than retrying forever', async () => {
    vi.mocked(projects.insert).mockResolvedValue('slug-taken');

    const error = await rejectionOf(
      handler.execute(new CreateProjectCommand({ scope: scope(), input: INPUT })),
    );

    expectProjectError(error, ProjectSlugUnavailableError, ProjectErrors.SLUG_UNAVAILABLE, {
      detail: 'Every slug derived from “Client sites” is taken',
    });
    // The plain slug, then the one carrying the project's own id: no third guess.
    expect(projects.insert).toHaveBeenCalledTimes(2);
  });

  it('writes nothing when a repository cannot be resolved', async () => {
    vi.mocked(settings.repositories).mockRejectedValue(new Error('GITHUB_010'));

    await expect(
      handler.execute(new CreateProjectCommand({ scope: scope(), input: INPUT })),
    ).rejects.toThrow('GITHUB_010');
    expect(projects.insert).not.toHaveBeenCalled();
  });
});
