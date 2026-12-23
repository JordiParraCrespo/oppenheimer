import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import type { DomainEvent } from '@oppenheimer/backend-ddd';
import { DataSource, type EntityManager } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTestDatabase } from '../../__tests__/integration-services';
import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { CloudAgentErrors } from '../../cloud-agents/domain/cloud-agents.errors';
import { hostVitalsFake } from '../../hosts/__tests__/hosts-ports.spec-support';
import { inboundEventLookupFake } from '../../inbound-events/__tests__/inbound-events-ports.spec-support';
import { StartCloudSessionCommand } from '../../sessions/commands/start-cloud-session/start-cloud-session.command';
import { AutomationLimitsResolver } from '../application/automation-limits.resolver';
import { AutomationRunTargetRegistry } from '../application/automation-run-target.registry';
import { RunDispatchResolver } from '../application/run-dispatch.resolver';
import { AutomationMapper } from '../automation.mapper';
import { AutomationRunMapper } from '../automation-run.mapper';
import { DispatchAutomationRunCommand } from '../commands/dispatch-automation-run/dispatch-automation-run.command';
import { DispatchAutomationRunCommandHandler } from '../commands/dispatch-automation-run/dispatch-automation-run.command-handler';
import { AutomationOrmEntity } from '../database/automation.orm-entity';
import { AutomationRepository } from '../database/automation.repository';
import { AutomationRevisionOrmEntity } from '../database/automation-revision.orm-entity';
import { AutomationRunOrmEntity } from '../database/automation-run.orm-entity';
import { AutomationRunRepository } from '../database/automation-run.repository';
import { AutomationTriggerOrmEntity } from '../database/automation-trigger.orm-entity';
import { AutomationTriggerSubjectOrmEntity } from '../database/automation-trigger-subject.orm-entity';
import { AutomationWebhookOrmEntity } from '../database/automation-webhook.orm-entity';
import { AutomationEntity } from '../domain/automation.entity';
import { AutomationRunEntity } from '../domain/automation-run.entity';
import { triggerFromInput } from '../domain/trigger-config.policy';
import { SessionRunTarget } from '../infrastructure/session-run-target.adapter';
import { ownerScopeResolverFake } from './automations-collaborators.spec-support';
import { automationSettingsRepositoryFake } from './automations-ports.spec-support';

/**
 * A cloud launch that succeeded though this side never recorded it, on an
 * automation then paused or deleted: the run must end up holding the session
 * its agent works in, never "skipped" over an agent nobody can see or stop.
 *
 * The dispatcher, its guards, the session target and both repositories are the
 * real ones on a real Postgres. The vendor is a local fake that keeps the two
 * promises the launch relies on (`StartCloudSessionCommandHandler`): one agent
 * and one session per idempotency key. The guards' own decision table is
 * `dispatch-automation-run.command-handler.spec.ts`'s.
 */
describe('a cloud launch whose acknowledgement was lost (integration)', () => {
  let dataSource: DataSource;
  let automations: AutomationRepository;
  let runs: AutomationRunRepository;
  let handler: DispatchAutomationRunCommandHandler;
  let organizationId: string;
  let projectId: string;
  let userId: string;
  let cloud: FakeCloud;
  let staged: DomainEvent[];

  /** The vendor and the sessions table, as a launch's command leaves them. */
  class FakeCloud {
    readonly agents = new Set<string>();
    readonly prompts: string[] = [];
    /** The vendor starts the agent and its answer never arrives. */
    losesAnswer = false;
    /** Held before the vendor answers. */
    answering: Promise<void> = Promise.resolve();

    readonly execute = async (command: unknown): Promise<{ sessionId: string; hints: [] }> => {
      if (!(command instanceof StartCloudSessionCommand) || !command.idempotencyKey) {
        throw new Error('only a keyed cloud launch is expected here');
      }
      const key = command.idempotencyKey;
      this.prompts.push(command.input.prompt);
      this.agents.add(key);
      if (this.losesAnswer) throw new AppError(CloudAgentErrors.PROVIDER_UNAVAILABLE);
      await this.answering;
      return { sessionId: await insertSession({ key }), hints: [] };
    };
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
      new AutomationMapper(runMapper),
      runMapper,
    );
    runs = new AutomationRunRepository(
      dataSource.getRepository(AutomationRunOrmEntity),
      dataSource,
      outbox,
      runMapper,
    );
    const targets = new AutomationRunTargetRegistry();
    targets.registerAll([
      new SessionRunTarget(
        runs,
        automations,
        hostVitalsFake(),
        commandBusFake((command) => cloud.execute(command)),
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
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  afterEach(() => vi.restoreAllMocks());

  beforeEach(async () => {
    cloud = new FakeCloud();
    staged = [];
    userId = randomUUID();
    await dataSource.query(
      `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
       VALUES ($1, $2, 'Ada', 'Ada', 'Byron', false)`,
      [userId, `${userId}@example.com`],
    );
    ({ organizationId, projectId } = await insertWorkspace());
  });

  async function insertWorkspace() {
    const workspace = { organizationId: randomUUID(), projectId: randomUUID() };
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

  /** The session a key names, made once however many ask (`createIfUnclaimed`). */
  async function insertSession({
    key,
    origin = 'automation',
    workspace = { organizationId, projectId },
  }: {
    key: string;
    origin?: string;
    workspace?: { organizationId: string; projectId: string };
  }): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO "work_session"
         ("id", "organizationId", "projectId", "createdByUserId", "name", "slug", "agent",
          "state", "place", "origin", "idempotencyKey")
       VALUES ($1, $2, $3, $4, 'run', $5, 'cursor', 'open', 'cloud', $6, $7)
       ON CONFLICT DO NOTHING`,
      [id, workspace.organizationId, workspace.projectId, userId, `run-${id}`, origin, key],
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

  async function stop(automationId: string, how: 'paused' | 'deleted'): Promise<void> {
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

  /** The run holds the one session its one agent works in, announced once. */
  async function expectReconciled(runId: string): Promise<void> {
    const sessions = await sessionsOf(runId);
    expect(sessions).toHaveLength(1);
    expect(await stored(runId)).toMatchObject({
      outcome: 'dispatched',
      skipReason: null,
      sessionId: sessions[0],
    });
    expect([...cloud.agents]).toEqual([keyOf(runId)]);
    const announced = staged.filter((event) => event.aggregateId === runId);
    expect(announced).toHaveLength(1);
    expect(announced[0]).toMatchObject({ outcome: 'dispatched' });
  }

  describe.each(['paused', 'deleted'] as const)('on an automation then %s', (how) => {
    // What breaks this: the guard settling the run before anyone asks what it launched.
    it('finds the agent whose vendor never answered, asked again exactly as before', async () => {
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
      expect(new Set(cloud.prompts)).toEqual(new Set(['Audit the manifests.']));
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

  it('records a session already made even when the run has since gone stale', async () => {
    const { runId } = await fired();
    vi.spyOn(runs, 'save').mockRejectedValueOnce(new Error('the process died here'));
    await expect(deliver(runId)).rejects.toThrow('the process died here');
    await firedLongAgo(runId);

    await expect(deliver(runId)).resolves.toBe('dispatched');

    await expectReconciled(runId);
  });
});
