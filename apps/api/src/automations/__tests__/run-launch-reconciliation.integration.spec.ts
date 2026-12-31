import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError, systemClock } from '@oppenheimer/backend-core';
import { type DomainEvent, newId } from '@oppenheimer/backend-ddd';
import type { AutomationId, OrganizationId, ProjectId, UserId } from '@oppenheimer/shared';
import { DataSource, type EntityManager } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTestDatabase } from '../../__tests__/integration-services';
import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import type { CloudRunsPort } from '../../cloud-agents/application/cloud-runs.port';
import { CloudAgentErrors } from '../../cloud-agents/domain/cloud-agents.errors';
import { hostVitalsFake } from '../../hosts/__tests__/hosts-ports.spec-support';
import { inboundEventLookupFake } from '../../inbound-events/__tests__/inbound-events-ports.spec-support';
import { ProjectEntity } from '../../projects/domain/project.entity';
import {
  sessionNamingResolverFake,
  sessionPlanFactoryFake,
} from '../../sessions/__tests__/sessions-collaborators.spec-support';
import { StartCloudSessionCommand } from '../../sessions/commands/start-cloud-session/start-cloud-session.command';
import { StartCloudSessionCommandHandler } from '../../sessions/commands/start-cloud-session/start-cloud-session.command-handler';
import { SessionCheckoutOrmEntity } from '../../sessions/database/session-checkout.orm-entity';
import { SessionCloudRunOrmEntity } from '../../sessions/database/session-cloud-run.orm-entity';
import { WorkSessionMapper } from '../../sessions/database/work-session.mapper';
import { WorkSessionOrmEntity } from '../../sessions/database/work-session.orm-entity';
import { WorkSessionRepository } from '../../sessions/database/work-session.repository';
import { WorkSessionEventOrmEntity } from '../../sessions/database/work-session-event.orm-entity';
import { AutomationLimitsResolver } from '../application/automation-limits.resolver';
import { AutomationRunTargetRegistry } from '../application/runs/automation-run-target.registry';
import { RunDispatchResolver } from '../application/runs/run-dispatch.resolver';
import { DispatchAutomationRunCommand } from '../commands/dispatch-automation-run/dispatch-automation-run.command';
import { DispatchAutomationRunCommandHandler } from '../commands/dispatch-automation-run/dispatch-automation-run.command-handler';
import { AutomationMapper } from '../database/automation.mapper';
import { AutomationOrmEntity } from '../database/automation.orm-entity';
import { AutomationRepository } from '../database/automation.repository';
import { AutomationRevisionOrmEntity } from '../database/automation-revision.orm-entity';
import { AutomationRunMapper } from '../database/automation-run.mapper';
import { AutomationRunOrmEntity } from '../database/automation-run.orm-entity';
import { AutomationRunRepository } from '../database/automation-run.repository';
import { AutomationTriggerOrmEntity } from '../database/automation-trigger.orm-entity';
import { AutomationTriggerSubjectOrmEntity } from '../database/automation-trigger-subject.orm-entity';
import { AutomationWebhookOrmEntity } from '../database/automation-webhook.orm-entity';
import { AutomationEntity } from '../domain/automation.entity';
import { AutomationRunChangedDomainEvent } from '../domain/events/automation-run-changed.domain-event';
import { AutomationRunEntity } from '../domain/runs/automation-run.entity';
import { triggerFromInput } from '../domain/triggers/trigger-config.policy';
import { SessionRunTarget } from '../infrastructure/session-run-target.adapter';
import { ownerScopeResolverFake } from './automations-collaborators.spec-support';
import { automationSettingsRepositoryFake } from './automations-ports.spec-support';

/**
 * A cloud launch that succeeded though this side never recorded it, on an
 * automation then paused or deleted: the run must end up holding the session
 * its agent works in, never "skipped" over an agent nobody can see or stop.
 *
 * The dispatcher, its guards, the session target and both repositories are the
 * real ones on a real Postgres, and so are the command that starts a cloud
 * session and the sessions it writes. Only the vendor is a local fake, which
 * starts one agent per id. The guards' own decision table is
 * `dispatch-automation-run.command-handler.spec.ts`'s.
 */
describe('a cloud launch whose acknowledgement was lost (integration)', () => {
  let dataSource: DataSource;
  let automations: AutomationRepository;
  let runs: AutomationRunRepository;
  let handler: DispatchAutomationRunCommandHandler;
  let organizationId: OrganizationId;
  let projectId: ProjectId;
  let userId: UserId;
  let strangerId: string;
  let cloud: FakeCloud;
  let plan: ReturnType<typeof sessionPlanFactoryFake>;
  let staged: DomainEvent[];

  /** The vendor: one agent per id, however often it is asked to start it. */
  class FakeCloud implements Pick<CloudRunsPort, 'launch' | 'find'> {
    readonly agents = new Set<string>();
    /** Every request that could have started an agent. */
    readonly prompts: string[] = [];
    /** The vendor starts the agent and its answer never arrives. */
    losesAnswer = false;
    /** Held before the vendor answers. */
    answering: Promise<void> = Promise.resolve();

    readonly launch: CloudRunsPort['launch'] = async (_owner, _provider, { id, prompt }) => {
      this.prompts.push(prompt);
      this.agents.add(id);
      if (this.losesAnswer) throw new AppError(CloudAgentErrors.PROVIDER_UNAVAILABLE);
      await this.answering;
      return this.agent(id);
    };

    readonly find: CloudRunsPort['find'] = async (_owner, _provider, id) => {
      if (this.losesAnswer) throw new AppError(CloudAgentErrors.PROVIDER_UNAVAILABLE);
      return this.agents.has(id) ? this.agent(id) : null;
    };

    private agent(id: string) {
      return {
        externalId: `bc-${id}`,
        name: 'run',
        url: null,
        run: {
          runId: 'run-1',
          status: 'running' as const,
          branch: null,
          pullRequestUrl: null,
          summary: null,
        },
      };
    }
  }

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        AutomationOrmEntity,
        AutomationRevisionOrmEntity,
        AutomationTriggerOrmEntity,
        AutomationTriggerSubjectOrmEntity,
        AutomationRunOrmEntity,
        AutomationWebhookOrmEntity,
        WorkSessionOrmEntity,
        SessionCheckoutOrmEntity,
        WorkSessionEventOrmEntity,
        SessionCloudRunOrmEntity,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    const outbox = outboxServiceFake({
      transaction: <T>(work: (manager: EntityManager) => Promise<T>) =>
        dataSource.transaction(work),
      stageJob: async () => undefined,
      stageEvents: async (_manager, events) => {
        staged.push(...events);
      },
    });
    const runMapper = new AutomationRunMapper();
    automations = new AutomationRepository(
      dataSource.getRepository(AutomationOrmEntity),
      dataSource,
      outbox,
      new AutomationMapper(),
      runMapper,
    );
    runs = new AutomationRunRepository(
      dataSource.getRepository(AutomationRunOrmEntity),
      dataSource,
      outbox,
      runMapper,
    );
    plan = sessionPlanFactoryFake({
      resolveProject: async () =>
        ProjectEntity.createNew({
          id: projectId,
          organizationId,
          name: 'atlas',
          slug: 'atlas',
          repositories: [],
        }),
      cloudSourceOf: async () => ({
        repositoryUrl: 'https://github.com/acme/atlas',
        startingRef: 'main',
      }),
    });
    const startCloudSession = new StartCloudSessionCommandHandler(
      new WorkSessionRepository(
        dataSource.getRepository(WorkSessionOrmEntity),
        dataSource,
        new WorkSessionMapper(),
        outbox,
        systemClock,
      ),
      {
        launch: (...asked) => cloud.launch(...asked),
        find: (...asked) => cloud.find(...asked),
        read: () => Promise.reject(new Error('no run is read here')),
        followUp: () => Promise.reject(new Error('no follow-up is sent here')),
      },
      plan,
      sessionNamingResolverFake({ propose: async () => null, record: async () => undefined }),
      systemClock,
    );
    const targets = new AutomationRunTargetRegistry();
    targets.registerAll([
      new SessionRunTarget(
        runs,
        automations,
        hostVitalsFake(),
        commandBusFake((command) => {
          if (command instanceof StartCloudSessionCommand)
            return startCloudSession.execute(command);
          throw new Error('only a cloud launch is expected here');
        }),
      ),
    ]);
    handler = new DispatchAutomationRunCommandHandler(
      runs,
      automations,
      new RunDispatchResolver(
        new AutomationLimitsResolver(
          automationSettingsRepositoryFake({ find: async () => ({}) }),
          new ConfigService({}),
        ),
        ownerScopeResolverFake({ resolve: async (org, user) => emptyScope(user, org) }),
        targets,
        inboundEventLookupFake(),
      ),
      systemClock,
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  afterEach(() => vi.restoreAllMocks());

  beforeEach(async () => {
    cloud = new FakeCloud();
    staged = [];
    userId = newId();
    strangerId = randomUUID();
    for (const id of [userId, strangerId]) {
      await dataSource.query(
        `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
         VALUES ($1, $2, 'Ada', 'Ada', 'Byron', false)`,
        [id, `${id}@example.com`],
      );
    }
    ({ organizationId, projectId } = await insertWorkspace());
  });

  async function insertWorkspace() {
    const workspace = { organizationId: newId<OrganizationId>(), projectId: newId<ProjectId>() };
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [workspace.organizationId, `acme-${workspace.organizationId}`],
    );
    await dataSource.query(
      `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, 'atlas', 'atlas')`,
      [workspace.projectId, workspace.organizationId],
    );
    return workspace;
  }

  /** A session somebody else holds under a key. */
  async function insertSession({
    key,
    origin = 'automation',
    createdBy = userId,
    workspace = { organizationId, projectId },
  }: {
    key: string;
    origin?: string;
    createdBy?: string;
    workspace?: { organizationId: OrganizationId; projectId: ProjectId };
  }): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO "work_session"
         ("id", "organizationId", "projectId", "createdByUserId", "name", "slug", "agent",
          "state", "place", "origin", "idempotencyKey")
       VALUES ($1, $2, $3, $4, 'run', $5, 'cursor', 'open', 'cloud', $6, $7)
       ON CONFLICT DO NOTHING`,
      [
        id,
        workspace.organizationId,
        workspace.projectId,
        createdBy,
        `calm-otter-${id.slice(0, 6)}`,
        origin,
        key,
      ],
    );
    const [session]: { id: string }[] = await dataSource.query(
      `SELECT "id" FROM "work_session" WHERE "organizationId" = $1 AND "idempotencyKey" = $2`,
      [workspace.organizationId, key],
    );
    return session.id;
  }

  /** A cloud automation with one scheduled firing waiting for the dispatcher. */
  async function fired(): Promise<{ automation: AutomationEntity; runId: string }> {
    const automation = AutomationEntity.createNew({
      organizationId,
      projectId,
      ownerUserId: userId,
      name: 'Nightly audit',
      revision: {
        place: 'cursor',
        hostId: null,
        agent: 'cursor',
        model: null,
        permission: 'auto',
        effort: null,
        prompt: 'Audit the manifests.',
        repositories: [
          { installationId: randomUUID(), githubRepoId: '101', fullName: 'acme/atlas' },
        ],
        createdByUserId: userId,
      },
      triggers: [
        triggerFromInput(
          { source: 'schedule', frequency: 'daily', hour: 9, minute: 0, timezone: 'UTC' },
          0,
        ),
      ],
      active: true,
      now: new Date(),
    });
    await automations.insert(automation);
    const run = AutomationRunEntity.fire(
      {
        organizationId,
        automationId: automation.id,
        revisionId: automation.revision.id,
        triggerId: null,
        cause: 'schedule',
        causeKey: `schedule:${randomUUID()}`,
        causeSummary: { label: 'Schedule', text: 'Daily run', eventType: 'schedule' },
        inboundEventId: null,
        scheduledFor: null,
        requestedByUserId: null,
      },
      new Date(),
    );
    await runs.insertFiring(run, 'correlation');
    // Its firing announced itself; what follows is the dispatcher's.
    staged = [];
    return { automation, runId: run.id };
  }

  const keyOf = (runId: string) => `automation-run:${runId}`;
  const deliver = (runId: string) => handler.execute(new DispatchAutomationRunCommand({ runId }));
  const stored = async (runId: string) => (await runs.findOneForSystem(runId)).unwrap();
  const sessionsOf = async (runId: string) => {
    const rows: { id: string }[] = await dataSource.query(
      `SELECT "id" FROM "work_session" WHERE "organizationId" = $1 AND "idempotencyKey" = $2`,
      [organizationId, keyOf(runId)],
    );
    return rows.map((row) => row.id);
  };

  async function stop(automationId: AutomationId, how: 'paused' | 'deleted'): Promise<void> {
    const automation = (await automations.findOneByIdForSystem(automationId)).unwrap();
    if (how === 'paused') automation.pause('user', new Date());
    else automation.delete(new Date());
    expect(await automations.save(automation, automation.version)).toBe('saved');
  }

  async function firedLongAgo(runId: string): Promise<void> {
    await dataSource.query(
      `UPDATE "automation_run" SET "createdAt" = now() - interval '2 hours' WHERE "id" = $1`,
      [runId],
    );
  }

  /** Any request a first attempt had in flight has been answered or given up on. */
  async function claimedLongAgo(runId: string): Promise<void> {
    await dataSource.query(
      `UPDATE "automation_run" SET "claimedAt" = now() - interval '3 minutes', "availableAt" = now()
        WHERE "id" = $1`,
      [runId],
    );
  }

  /** The run holds the one session its one agent works in, announced once. */
  async function expectReconciled(runId: string): Promise<void> {
    const sessions = await sessionsOf(runId);
    expect(sessions).toHaveLength(1);
    expect(await stored(runId)).toMatchObject({
      outcome: 'dispatched',
      skipReason: null,
      sessionId: sessions[0],
    });
    expect([...cloud.agents]).toEqual(sessions);
    const launches = staged.filter(
      (event) =>
        event instanceof AutomationRunChangedDomainEvent &&
        event.aggregateId === runId &&
        event.outcome === 'dispatched',
    );
    expect(launches).toHaveLength(1);
  }

  describe.each(['paused', 'deleted'] as const)('on an automation then %s', (how) => {
    // What breaks this: the guard settling the run before anyone asks what it launched.
    it('finds the agent whose vendor never answered, without asking for it to be started again', async () => {
      const { automation, runId } = await fired();
      cloud.losesAnswer = true;
      await expect(deliver(runId)).rejects.toMatchObject({ code: 'CLOUD_AGENTS_006' });

      const edited = (await automations.findOneByIdForSystem(automation.id)).unwrap();
      edited.reviseSession({ revision: { prompt: 'Something else.' } }, userId, new Date());
      expect(await automations.save(edited, edited.version)).toBe('saved');
      await stop(automation.id, how);

      // The vendor stays silent for one more retry, which settles nothing.
      await expect(deliver(runId)).rejects.toMatchObject({ code: 'CLOUD_AGENTS_006' });
      expect(await stored(runId)).toMatchObject({ outcome: 'pending' });
      cloud.losesAnswer = false;

      await expect(deliver(runId)).resolves.toBe('dispatched');
      await expectReconciled(runId);
      expect(cloud.prompts).toEqual(['Audit the manifests.']);
      expect((await stored(runId)).revisionId).toBe(automation.revision.id);
    });

    it('records the session already made, without asking the vendor again', async () => {
      const { automation, runId } = await fired();
      vi.spyOn(runs, 'save').mockRejectedValueOnce(new Error('the process died here'));
      await expect(deliver(runId)).rejects.toThrow('the process died here');
      await stop(automation.id, how);

      await expect(deliver(runId)).resolves.toBe('dispatched');

      await expectReconciled(runId);
      expect(cloud.prompts).toHaveLength(1);
      await expect(deliver(runId)).resolves.toBe('settled');
    });

    it('keeps one agent and one session when the job is delivered twice at once', async () => {
      const { automation, runId } = await fired();
      cloud.losesAnswer = true;
      await expect(deliver(runId)).rejects.toMatchObject({ code: 'CLOUD_AGENTS_006' });
      cloud.losesAnswer = false;
      await stop(automation.id, how);

      await Promise.all([deliver(runId), deliver(runId)]);

      await expectReconciled(runId);
    });

    it('takes a late answer after another delivery already reconciled the run', async () => {
      const { automation, runId } = await fired();
      let answer = () => {};
      cloud.answering = new Promise((resolve) => {
        answer = resolve;
      });
      const slow = deliver(runId);
      await expect.poll(() => cloud.agents.size).toBe(1);
      await stop(automation.id, how);
      cloud.answering = Promise.resolve();
      await expect(deliver(runId)).resolves.toBe('dispatched');

      answer();
      await slow;

      await expectReconciled(runId);
    });

    it('launches nothing for a run that never reached its launch', async () => {
      const { automation, runId } = await fired();
      await stop(automation.id, how);

      await expect(deliver(runId)).resolves.toBe(how);

      expect(cloud.prompts).toEqual([]);
      expect(await stored(runId)).toMatchObject({ outcome: 'skipped', skipReason: how });
    });

    it('never takes a session that is not the run’s own launch', async () => {
      const { automation, runId } = await fired();
      // The key in another workspace, a person's request under it here, and another run's session.
      await insertSession({ key: keyOf(runId), workspace: await insertWorkspace() });
      await insertSession({ key: keyOf(runId), origin: 'person' });
      await insertSession({ key: keyOf(randomUUID()) });
      await stop(automation.id, how);

      await expect(deliver(runId)).resolves.toBe(how);

      expect(await stored(runId)).toMatchObject({ outcome: 'skipped', sessionId: null });
    });

    // What breaks this: a slot claim read as proof that the vendor was asked.
    it('starts no agent for a launch that failed before the vendor was asked', async () => {
      const { automation, runId } = await fired();
      plan.resolveProject.mockRejectedValueOnce(new Error('the database went away'));
      await expect(deliver(runId)).rejects.toThrow('the database went away');
      await stop(automation.id, how);

      await expect(deliver(runId)).resolves.toBe('deferred');
      await claimedLongAgo(runId);
      await expect(deliver(runId)).resolves.toBe(how);

      expect(cloud.agents.size).toBe(0);
      expect(cloud.prompts).toEqual([]);
      expect(await sessionsOf(runId)).toEqual([]);
      expect(await stored(runId)).toMatchObject({ outcome: 'skipped', skipReason: how });
    });

    // What breaks this: settling on the vendor's first "no such agent" while the request is still on its way.
    it('finds an agent that only appears after the first look for it', async () => {
      const { automation, runId } = await fired();
      cloud.losesAnswer = true;
      await expect(deliver(runId)).rejects.toMatchObject({ code: 'CLOUD_AGENTS_006' });
      cloud.losesAnswer = false;
      await stop(automation.id, how);
      const [late] = cloud.agents;
      cloud.agents.clear();

      await expect(deliver(runId)).resolves.toBe('deferred');
      cloud.agents.add(late);
      await claimedLongAgo(runId);

      await expect(deliver(runId)).resolves.toBe('dispatched');
      await expectReconciled(runId);
      expect(cloud.prompts).toHaveLength(1);
    });

    // What breaks this: taking whatever session the run's key answers with.
    it.each([
      ['a person’s', 'person', () => userId],
      ['another account’s', 'automation', () => strangerId],
    ])(
      'never links %s session made under its key after the answer was lost',
      async (_, origin, by) => {
        const { automation, runId } = await fired();
        cloud.losesAnswer = true;
        await expect(deliver(runId)).rejects.toMatchObject({ code: 'CLOUD_AGENTS_006' });
        cloud.losesAnswer = false;
        await stop(automation.id, how);
        await insertSession({ key: keyOf(runId), origin, createdBy: by() });

        await expect(deliver(runId)).resolves.toBe(how);

        expect(await stored(runId)).toMatchObject({ outcome: 'skipped', sessionId: null });
        expect(cloud.prompts).toHaveLength(1);
      },
    );

    it('stops asking once the run is too old to start', async () => {
      const { automation, runId } = await fired();
      cloud.losesAnswer = true;
      await expect(deliver(runId)).rejects.toMatchObject({ code: 'CLOUD_AGENTS_006' });
      await stop(automation.id, how);
      await firedLongAgo(runId);

      await expect(deliver(runId)).resolves.toBe(how);

      expect(cloud.prompts).toHaveLength(1);
    });
  });

  it('never links a person’s session under its key while the automation still runs', async () => {
    const { runId } = await fired();
    await insertSession({ key: keyOf(runId), origin: 'person' });

    await expect(deliver(runId)).resolves.toBe('not_launchable');

    expect(await stored(runId)).toMatchObject({ outcome: 'skipped', sessionId: null });
    expect(cloud.prompts).toEqual([]);
  });

  it('starts the agent of a running automation whose first attempt never asked for it', async () => {
    const { runId } = await fired();
    plan.resolveProject.mockRejectedValueOnce(new Error('the database went away'));
    await expect(deliver(runId)).rejects.toThrow('the database went away');

    await expect(deliver(runId)).resolves.toBe('dispatched');

    await expectReconciled(runId);
  });

  it('records a session already made even when the run has since gone stale', async () => {
    const { runId } = await fired();
    vi.spyOn(runs, 'save').mockRejectedValueOnce(new Error('the process died here'));
    await expect(deliver(runId)).rejects.toThrow('the process died here');
    await firedLongAgo(runId);

    await expect(deliver(runId)).resolves.toBe('dispatched');

    await expectReconciled(runId);
  });
});
