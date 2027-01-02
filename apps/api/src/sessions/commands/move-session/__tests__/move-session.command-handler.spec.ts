import type { AccessScope } from '@oppenheimer/backend-authz';
import type { ProjectId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { projectLookupFake } from '../../../../projects/__tests__/projects-ports.spec-support';
import type { ProjectLookupPort } from '../../../../projects/application/project-lookup.port';
import { ProjectEntity } from '../../../../projects/domain/project.entity';
import {
  type WorkSessionRepositoryFake,
  workSessionRepositoryFake,
} from '../../../__tests__/session-repository.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import { SessionCheckoutEntity } from '../../../domain/checkouts/session-checkout.entity';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { MoveSessionCommand } from '../move-session.command';
import { MoveSessionCommandHandler } from '../move-session.command-handler';

const SCOPE: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function project(id: ProjectId, githubRepoIds: string[]): ProjectEntity {
  return ProjectEntity.create({
    id,
    props: {
      organizationId: testId('org-acme'),
      name: `Project ${id}`,
      slug: id,
      archivedAt: null,
      createdByUserId: testId('user-1'),
      defaultHostId: null,
      defaultAgent: null,
      isUnassigned: false,
      repositories: githubRepoIds.map((githubRepoId, index) => ({
        installationId: 'installation-1',
        githubRepoId,
        repositoryFullName: `acme/repo-${githubRepoId}`,
        baseBranch: 'main',
        isDefault: index === 0,
      })),
    },
  });
}

function session(githubRepoIds: string[]): WorkSessionEntity {
  const work = WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('home'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
  });
  for (const githubRepoId of githubRepoIds) {
    work.attachCheckout(
      SessionCheckoutEntity.createNew({
        organizationId: testId('org-acme'),
        sessionId: work.id,
        installationId: 'installation-1',
        githubRepoId,
        repositoryFullName: `acme/repo-${githubRepoId}`,
        directoryName: `repo-${githubRepoId}`,
        baseBranch: 'main',
        branch: `oppenheimer/home/${work.slug}`,
      }),
    );
  }
  return work;
}

describe('MoveSessionCommandHandler', () => {
  let work: WorkSessionEntity;
  let sessions: WorkSessionRepositoryFake;
  let projects: ProjectLookupPort;
  let handler: MoveSessionCommandHandler;

  beforeEach(() => {
    work = session(['42']);
    sessions = workSessionRepositoryFake({
      findOneById: async () => Some(work),
      appendMove: async () => 'moved',
    });
    projects = projectLookupFake({
      findOneById: vi.fn(async (_scope: AccessScope, id: ProjectId) => Some(project(id, ['7']))),
    });
    handler = new MoveSessionCommandHandler(
      new SessionLoaderResolver(sessions),
      sessions,
      projects,
    );
  });

  const move = (projectId: ProjectId) =>
    handler.execute(new MoveSessionCommand({ scope: SCOPE, sessionId: work.id, projectId }));

  it('lists the session under the target, whatever repositories the target holds', async () => {
    // No membership rule: a project's repositories are suggestions, and a
    // session may work on any repository in any project.
    const { sessionId, hints } = await move(testId('narrow'));

    expect(sessionId).toBe(work.id);
    expect(hints).toEqual([]);
    expect(sessions.appendMove).toHaveBeenCalledWith(work, 'narrow', [
      expect.objectContaining({
        kind: SESSION_EVENT_KINDS.MOVED,
        source: 'api',
        payload: { from: 'home', to: 'narrow' },
      }),
    ]);
  });

  it('writes nothing when the session is already there', async () => {
    await move(testId('home'));

    expect(projects.findOneById).not.toHaveBeenCalled();
    expect(sessions.appendMove).not.toHaveBeenCalled();
  });

  it('refuses a closed session', async () => {
    work.recordEvents([
      {
        seq: 1,
        kind: SESSION_EVENT_KINDS.CLOSED,
        payload: {},
        occurredAt: new Date(),
      },
    ]);

    await expect(move(testId('wide'))).rejects.toMatchObject({ code: 'SESSIONS_005' });
  });

  it('reports a target the caller cannot see as not found', async () => {
    vi.mocked(projects.findOneById).mockResolvedValue(None);

    await expect(move(testId('elsewhere'))).rejects.toMatchObject({ code: 'PROJECTS_001' });
  });

  it('refuses when an archive of the target committed first', async () => {
    sessions.appendMove.mockResolvedValue('project-archived');

    await expect(move(testId('wide'))).rejects.toMatchObject({ code: 'SESSIONS_006' });
  });
});
