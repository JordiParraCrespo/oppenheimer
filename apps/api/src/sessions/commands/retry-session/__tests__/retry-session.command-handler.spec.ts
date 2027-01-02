import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { hostAccessFake } from '../../../../hosts/__tests__/hosts-ports.spec-support';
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
import { RetrySessionCommand } from '../retry-session.command';
import { RetrySessionCommandHandler } from '../retry-session.command-handler';

/**
 * Try again under "The session did not start" sends the host the same create,
 * with the first task the log kept, and only for a start that failed.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function session(failed: boolean) {
  const work = WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'bold-thistle-rnr3rj',
    agent: 'claude-code',
  });
  work.recordEvents([
    {
      seq: 1,
      kind: SESSION_EVENT_KINDS.REQUESTED,
      payload: {},
      occurredAt: new Date(),
    },
  ]);
  if (failed) {
    work.recordEvents([
      {
        seq: 2,
        kind: SESSION_EVENT_KINDS.FAILED,
        payload: { code: 'SESS_019' },
        occurredAt: new Date(),
      },
    ]);
  }
  return work;
}

function project() {
  return ProjectEntity.createNew({
    organizationId: testId('org-acme'),
    name: 'oppenheimer',
    slug: 'oppenheimer',
    repositories: [
      {
        installationId: 'installation-1',
        githubRepoId: '42',
        repositoryFullName: 'acme/oppenheimer',
        baseBranch: 'main',
        isDefault: true,
      },
    ],
  });
}

describe('RetrySessionCommandHandler', () => {
  let sessions: WorkSessionRepositoryFake;
  let dispatch: SessionDispatchFake;
  let launches: ReturnType<typeof sessionLaunchSpecFactoryFake>;
  let handler: RetrySessionCommandHandler;

  function given(work: WorkSessionEntity) {
    sessions.findOneById.mockResolvedValue(Some(work));
    return new RetrySessionCommand({ scope: SCOPE, sessionId: work.id });
  }

  beforeEach(() => {
    // `findOneById` answers only once a test says which session it holds (`given`).
    sessions = workSessionRepositoryFake({
      appendEventsIf: async () => ({ accepted: [], rejected: [], appended: [] }),
      findFirstPrompt: async () => ({ prompt: 'Bot tool parameter limits' }),
    });
    const projects = projectLookupFake({
      findOneById: vi.fn().mockResolvedValue(Some(project())),
    });
    const hosts = hostAccessFake({ assertUsable: async () => ({ probedTools: null }) });
    dispatch = sessionDispatchFake({ create: async () => ({ delivered: true, hints: [] }) });
    launches = sessionLaunchSpecFactoryFake({
      build: async () => ({
        organizationSlug: 'acme',
        workspaceId: 'org-acme',
        prompt: 'Bot tool parameter limits',
      }),
    });
    handler = new RetrySessionCommandHandler(
      new SessionLoaderResolver(sessions),
      sessions,
      projects,
      hosts,
      dispatch,
      launches,
    );
  });

  it('records the retry and sends the same create with the first task the log kept', async () => {
    const work = session(true);
    await expect(handler.execute(given(work))).resolves.toEqual({ sessionId: work.id, hints: [] });

    expect(sessions.appendEventsIf).toHaveBeenCalledWith(
      work,
      [expect.objectContaining({ kind: SESSION_EVENT_KINDS.RETRY_REQUESTED, source: 'api' })],
      expect.any(Function),
    );
    // Regression: a retry that dropped the task started an agent with nothing to do.
    expect(launches.build).toHaveBeenCalledWith(work, { prompt: 'Bot tool parameter limits' });
    expect(dispatch.create).toHaveBeenCalledOnce();
  });

  it('refuses with SESSIONS_052, and sends nothing, for a session whose start did not fail', async () => {
    await expect(handler.execute(given(session(false)))).rejects.toMatchObject({
      code: 'SESSIONS_052',
    });
    expect(sessions.appendEventsIf).not.toHaveBeenCalled();
    expect(dispatch.create).not.toHaveBeenCalled();
  });

  it('refuses with SESSIONS_052 a cloud task that started at its vendor and failed there', () => {
    // Regression: its host holds the task, so the create was ignored and the
    // session sat in starting for good.
    const work = WorkSessionEntity.request({
      organizationId: testId('org-acme'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'quiet-heron-k2p9x1',
      agent: 'codex',
      place: 'cloud',
    });
    const at = new Date();
    work.recordEvents([
      { seq: 1, kind: SESSION_EVENT_KINDS.REQUESTED, payload: {}, occurredAt: at },
    ]);
    work.recordEvents([
      {
        seq: 2,
        kind: SESSION_EVENT_KINDS.STARTED,
        payload: { agentSessionId: 'task_e_123' },
        occurredAt: at,
      },
    ]);
    work.recordEvents([{ seq: 3, kind: SESSION_EVENT_KINDS.FAILED, payload: {}, occurredAt: at }]);
    expect(work.cloudSessionId).toBe('task_e_123');

    return expect(handler.execute(given(work)))
      .rejects.toMatchObject({ code: 'SESSIONS_052' })
      .then(() => expect(dispatch.create).not.toHaveBeenCalled());
  });

  it('sends one create when two presses race: the one that lost the append sends none', async () => {
    sessions.appendEventsIf.mockResolvedValue(null);
    await handler.execute(given(session(true)));
    expect(dispatch.create).not.toHaveBeenCalled();
  });
});
