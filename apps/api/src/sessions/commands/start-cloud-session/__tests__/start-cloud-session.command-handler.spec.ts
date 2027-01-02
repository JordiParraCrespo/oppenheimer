import { AppError, systemClock } from '@oppenheimer/backend-core';
import type { OrganizationId, ProjectId, UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { cloudRunsFake } from '../../../../cloud-agents/__tests__/cloud-agents-ports.spec-support';
import type { CloudRunsPort } from '../../../../cloud-agents/application/cloud-runs.port';
import { CloudAgentErrors } from '../../../../cloud-agents/domain/cloud-agents.errors';
import { ProjectEntity } from '../../../../projects/domain/project.entity';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import { storedSession } from '../../../__tests__/session-rows.spec-support';
import {
  sessionNamingResolverFake,
  sessionPlanFactoryFake,
} from '../../../__tests__/sessions-collaborators.spec-support';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import type { WorkSessionEntity } from '../../../domain/work-session.entity';
import { StartCloudSessionCommand } from '../start-cloud-session.command';
import { StartCloudSessionCommandHandler } from '../start-cloud-session.command-handler';

/**
 * A cloud session asks its vendor first, on the caller's key, and stores the
 * session only once the vendor started its agent: a refusal stores nothing,
 * and a retry with the same key returns the session without asking again.
 * The database's half (no host, the run beside it) is the integration
 * suite's ("a cloud session").
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const INPUT = {
  provider: 'cursor' as const,
  projectId: testId<ProjectId>('project-1'),
  checkout: { installationId: 'installation-1', githubRepoId: 42 },
  prompt: 'Fix the login redirect loop',
  model: 'grok-4.7',
};

const project = ProjectEntity.createNew({
  organizationId: testId('org-acme'),
  name: 'api',
  slug: 'api',
  repositories: [],
});

function setup(launch: CloudRunsPort['launch'], existing?: WorkSessionEntity) {
  const sessions = workSessionRepositoryFake({
    findOneByIdempotencyKey: async () => (existing ? Some(existing) : None),
    createIfUnclaimed: async (session) => ({ session, created: true, refused: null }),
  });
  const runs = cloudRunsFake({ launch, find: async () => null });
  const plan = sessionPlanFactoryFake({
    resolveProject: vi.fn().mockResolvedValue(project),
    cloudSourceOf: vi.fn().mockResolvedValue({
      repositoryUrl: 'https://github.com/acme/api',
      startingRef: 'main',
    }),
  });
  const naming = sessionNamingResolverFake({
    propose: vi.fn().mockResolvedValue(null),
    record: vi.fn(),
  });
  const handler = new StartCloudSessionCommandHandler(sessions, runs, plan, naming, systemClock);
  return { handler, sessions, runs, plan };
}

const command = (idempotencyKey: string | null = null) =>
  new StartCloudSessionCommand({
    scope: SCOPE,
    userId: testId('user-1'),
    input: INPUT,
    idempotencyKey,
    origin: 'person',
  });

describe('StartCloudSessionCommandHandler', () => {
  it('starts the vendor’s agent under the session’s id, then stores the session with its run and first entries', async () => {
    const { handler, sessions, runs } = setup(async (_owner, _provider, launch) => ({
      externalId: `bc-${launch.id}`,
      name: 'Fix the login redirect loop',
      url: `https://cursor.com/agents?id=bc-${launch.id}`,
      run: { runId: 'run-1', status: 'running', branch: null, pullRequestUrl: null, summary: null },
    }));

    const { sessionId } = await handler.execute(command());

    expect(runs.launch).toHaveBeenCalledWith(
      { organizationId: 'org-acme', userId: 'user-1' },
      'cursor',
      {
        id: sessionId,
        prompt: INPUT.prompt,
        repositoryUrl: 'https://github.com/acme/api',
        startingRef: 'main',
        model: 'grok-4.7',
      },
    );
    const [stored, events] = sessions.createIfUnclaimed.mock.calls[0];
    expect(stored).toMatchObject({ id: sessionId, place: 'cloud', hostId: null, agent: 'cursor' });
    expect(stored.cloudRun).toMatchObject({ externalId: `bc-${sessionId}`, status: 'running' });
    expect(events.map((event) => event.kind)).toEqual([
      SESSION_EVENT_KINDS.REQUESTED,
      SESSION_EVENT_KINDS.PROMPT_FIRST,
      SESSION_EVENT_KINDS.STARTED,
      SESSION_EVENT_KINDS.AGENT_OBSERVED,
    ]);
  });

  it('stores nothing when the vendor refuses the launch', async () => {
    const { handler, sessions } = setup(async () => {
      throw new AppError(CloudAgentErrors.REQUEST_REFUSED, { detail: 'Cursor: Out of usage' });
    });

    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'CLOUD_AGENTS_010' });
    expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
  });

  it('answers a retry with the session it already started, without asking the vendor again', async () => {
    const existing = storedSession(testId('session-1'), { hostId: null, place: 'cloud' });
    const { handler, runs, sessions } = setup(vi.fn(), existing);

    await expect(handler.execute(command('key-1'))).resolves.toEqual({
      sessionId: 'session-1',
      hints: [],
    });
    expect(runs.launch).not.toHaveBeenCalled();
    expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
  });

  // What breaks this: a new id per attempt, so each retry of a lost launch starts another agent on the person's key.
  it('asks again under the same id after a launch whose answer was lost, and under another for another key', async () => {
    const { handler, runs, sessions } = setup(async () => {
      throw new AppError(CloudAgentErrors.PROVIDER_UNAVAILABLE);
    });
    for (const key of ['automation-run:1', 'automation-run:1', 'automation-run:2', null, null]) {
      await expect(handler.execute(command(key))).rejects.toMatchObject({
        code: 'CLOUD_AGENTS_006',
      });
    }

    const [first, retry, ...others] = vi.mocked(runs.launch).mock.calls.map(([, , { id }]) => id);
    expect(retry).toBe(first);
    expect(new Set([first, ...others]).size).toBe(4);
    expect(first).toMatch(/^[\da-f]{8}-[\da-f]{4}-8[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
  });

  // What breaks this: a recovery that falls back to asking the vendor to start the agent.
  it('records the agent a lost launch started, or refuses with SESSIONS_001, and never starts one', async () => {
    const { handler, runs, sessions } = setup(vi.fn());
    const recovery = new StartCloudSessionCommand({
      scope: SCOPE,
      userId: testId('user-1'),
      input: INPUT,
      idempotencyKey: 'automation-run:1',
      origin: 'automation',
      recoverOnly: true,
    });
    await expect(handler.execute(recovery)).rejects.toMatchObject({ code: 'SESSIONS_001' });
    expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();

    vi.mocked(runs.find).mockImplementation(async (_owner, _provider, id) => ({
      externalId: `bc-${id}`,
      name: 'Fix the login redirect loop',
      url: null,
      run: { runId: 'run-1', status: 'running', branch: null, pullRequestUrl: null, summary: null },
    }));
    const { sessionId } = await handler.execute(recovery);

    const [stored] = sessions.createIfUnclaimed.mock.calls[0];
    expect(stored.cloudRun).toMatchObject({ externalId: `bc-${sessionId}` });
    expect(runs.launch).not.toHaveBeenCalled();
  });

  // What breaks this: an edit saved between two attempts of a run giving the second one its own agent.
  it('asks for one agent per automation run, whatever changed between its attempts', async () => {
    const { handler, runs } = setup(async () => {
      throw new AppError(CloudAgentErrors.PROVIDER_UNAVAILABLE);
    });
    for (const prompt of ['Do it', 'Do it differently']) {
      const attempt = new StartCloudSessionCommand({
        scope: SCOPE,
        userId: testId('user-1'),
        input: { ...INPUT, prompt },
        idempotencyKey: 'automation-run:1',
        origin: 'automation',
      });
      await expect(handler.execute(attempt)).rejects.toMatchObject({ code: 'CLOUD_AGENTS_006' });
    }

    const [first, retry] = vi.mocked(runs.launch).mock.calls.map(([, , { id }]) => id);
    expect(retry).toBe(first);
  });

  // What breaks this: GitHub's answer in the id, where a renamed repository or default branch starts a second agent.
  it.each(['person', 'automation'] as const)(
    'asks a %s’s retry for the same agent when GitHub names another default branch and repository',
    async (origin) => {
      const { handler, runs, plan } = setup(async () => {
        throw new AppError(CloudAgentErrors.PROVIDER_UNAVAILABLE);
      });
      const attempt = () =>
        handler.execute(
          new StartCloudSessionCommand({
            scope: SCOPE,
            userId: testId('user-1'),
            input: INPUT,
            idempotencyKey: 'key-1',
            origin,
          }),
        );
      await expect(attempt()).rejects.toMatchObject({ code: 'CLOUD_AGENTS_006' });
      vi.mocked(plan.cloudSourceOf).mockResolvedValue({
        repositoryUrl: 'https://github.com/acme/renamed',
        startingRef: 'trunk',
      });
      await expect(attempt()).rejects.toMatchObject({ code: 'CLOUD_AGENTS_006' });

      const [first, retry] = vi.mocked(runs.launch).mock.calls.map(([, , launch]) => launch);
      expect(retry.startingRef).toBe('trunk');
      expect(retry.id).toBe(first.id);
    },
  );
});
