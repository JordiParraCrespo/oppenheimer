import { AppError } from '@oppenheimer/backend-core';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  type HostAccessFake,
  hostAccessFake,
} from '../../../../hosts/__tests__/hosts-ports.spec-support';
import { HostErrors } from '../../../../hosts/domain/hosts.errors';
import { projectLookupFake } from '../../../../projects/__tests__/projects-ports.spec-support';
import { ProjectEntity } from '../../../../projects/domain/project.entity';
import {
  type WorkSessionRepositoryFake,
  workSessionRepositoryFake,
} from '../../../__tests__/session-repository.spec-support';
import { sessionLaunchSpecFactoryFake } from '../../../__tests__/sessions-collaborators.spec-support';
import {
  type SessionDispatchFake,
  sessionDispatchFake,
} from '../../../__tests__/sessions-ports.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { RestartSessionCommand } from '../restart-session.command';
import { RestartSessionCommandHandler } from '../restart-session.command-handler';

/**
 * Restart starts the agent again on the session's host, so it asks the same
 * question a create does: may the caller still use that host?
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function session(place: 'worktree' | 'cloud' = 'worktree') {
  return WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
    place,
  });
}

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

describe('RestartSessionCommandHandler', () => {
  let sessions: WorkSessionRepositoryFake;
  let hosts: HostAccessFake;
  let dispatch: SessionDispatchFake;
  let handler: RestartSessionCommandHandler;
  let work: WorkSessionEntity;
  let launches: ReturnType<typeof sessionLaunchSpecFactoryFake>;

  beforeEach(() => {
    work = session();
    work.recordEvents([{ seq: 1, kind: 'session.started', payload: {}, occurredAt: new Date() }]);
    sessions = workSessionRepositoryFake({
      findOneById: async () => Some(work),
      appendEvents: async () => ({ accepted: [], rejected: [], appended: [] }),
      findFirstPrompt: async () => ({ prompt: 'delete the old branches' }),
    });
    const projects = projectLookupFake({
      findOneById: vi.fn().mockResolvedValue(Some(project())),
    });
    hosts = hostAccessFake({ assertUsable: async () => ({ probedTools: null }) });
    dispatch = sessionDispatchFake({
      restart: async () => ({ delivered: true, hints: [] }),
      create: async () => ({ delivered: true, hints: [] }),
    });
    launches = sessionLaunchSpecFactoryFake({
      build: async () => ({ organizationSlug: 'acme', workspaceId: 'org-acme' }),
    });
    handler = new RestartSessionCommandHandler(
      new SessionLoaderResolver(sessions),
      sessions,
      projects,
      hosts,
      dispatch,
      launches,
    );
  });

  const command = () => new RestartSessionCommand({ scope: SCOPE, sessionId: work.id });

  it('records the request and dispatches it on a host the caller can still use', async () => {
    await expect(handler.execute(command())).resolves.toEqual({ sessionId: work.id, hints: [] });

    expect(hosts.assertUsable).toHaveBeenCalledWith(SCOPE, 'host-1');
    // A request, not an outcome: the session opens when the host says it did.
    expect(sessions.appendEvents).toHaveBeenCalledWith(work, [
      expect.objectContaining({ kind: SESSION_EVENT_KINDS.RESTART_REQUESTED, source: 'api' }),
    ]);
    expect(dispatch.restart).toHaveBeenCalledOnce();
  });

  it('launches a session its host has not said it started, then restarts it', async () => {
    // A host that never had it refuses a restart alone; one stopped before its
    // word got here takes a launch alone as sent before the stop. Either way
    // the session could never be brought back.
    work = session();

    await expect(handler.execute(command())).resolves.toEqual({ sessionId: work.id, hints: [] });

    expect(launches.build).toHaveBeenCalledWith(work, { prompt: 'delete the old branches' });
    expect(dispatch.create).toHaveBeenCalledOnce();
    expect(dispatch.restart).toHaveBeenCalledOnce();
    expect(dispatch.create.mock.invocationCallOrder[0]).toBeLessThan(
      dispatch.restart.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('sends no restart after a launch that found the host away', async () => {
    work = session();
    dispatch.create.mockResolvedValue({ delivered: false, hints: ['host_offline'] });

    const { hints } = await handler.execute(command());

    expect(hints).toEqual(['host_offline']);
    expect(dispatch.restart).not.toHaveBeenCalled();
  });

  it('sends a cloud session the launch alone: its host has nothing to restart', async () => {
    work = session('cloud');

    await handler.execute(command());

    expect(dispatch.create).toHaveBeenCalledOnce();
    expect(dispatch.restart).not.toHaveBeenCalled();
  });

  it('refuses with HOSTS_001, and records and dispatches nothing, once the host is out of reach', async () => {
    hosts.assertUsable.mockRejectedValue(new AppError(HostErrors.NOT_FOUND));

    // Regression: a caller whose grant was revoked could still start the agent
    // again on the machine.
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'HOSTS_001' });
    expect(sessions.appendEvents).not.toHaveBeenCalled();
    expect(dispatch.restart).not.toHaveBeenCalled();
  });
});
