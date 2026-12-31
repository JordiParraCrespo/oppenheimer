import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { type AccessScope, emptyScope } from '@oppenheimer/backend-authz';
import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type {
  AutomationId,
  BotId,
  HostId,
  OrganizationId,
  ProjectId,
  SessionId,
  UserId,
} from '@oppenheimer/shared';
import { AUTOMATION_RUN_STATUSES, type AutomationRunStatus } from '@oppenheimer/shared/automations';
import { Some } from 'oxide.ts';
import { DataSource, type EntityManager } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { commandBusFake, queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { planOf, sentStatements } from '../../__tests__/sent-statements.spec-support';
import { sessionsWaitingForALock } from '../../__tests__/uncommitted-write.spec-support';
import { hostVitalsFake } from '../../hosts/__tests__/hosts-ports.spec-support';
import { inboundEventLookupFake } from '../../inbound-events/__tests__/inbound-events-ports.spec-support';
import { workspaceLookupFake } from '../../organizations/__tests__/organizations-ports.spec-support';
import { AutomationLimitsResolver } from '../application/automation-limits.resolver';
import { PasswordResetRevokesWebhooksDomainEventHandler } from '../application/event-handlers/password-reset.domain-event-handler';
import { BranchSessionBotsResolver } from '../application/triggers/branch-session-bots.resolver';
import { FireDueSchedulesCommand } from '../commands/fire-due-schedules/fire-due-schedules.command';
import { FireDueSchedulesCommandHandler } from '../commands/fire-due-schedules/fire-due-schedules.command-handler';
import { FireEventTriggersCommand } from '../commands/fire-event-triggers/fire-event-triggers.command';
import { FireEventTriggersCommandHandler } from '../commands/fire-event-triggers/fire-event-triggers.command-handler';
import { UpdateAutomationSettingsCommand } from '../commands/update-automation-settings/update-automation-settings.command';
import { UpdateAutomationSettingsCommandHandler } from '../commands/update-automation-settings/update-automation-settings.command-handler';
import { AutomationMapper } from '../database/automation.mapper';
import { AutomationOrmEntity } from '../database/automation.orm-entity';
import { AutomationRepository } from '../database/automation.repository';
import { AutomationRevisionOrmEntity } from '../database/automation-revision.orm-entity';
import { AutomationRunMapper } from '../database/automation-run.mapper';
import { AutomationRunOrmEntity } from '../database/automation-run.orm-entity';
import { AutomationRunRepository } from '../database/automation-run.repository';
import { AutomationSettingsOrmEntity } from '../database/automation-settings.orm-entity';
import { AutomationSettingsRepository } from '../database/automation-settings.repository';
import { AutomationTriggerOrmEntity } from '../database/automation-trigger.orm-entity';
import { AutomationTriggerSubjectOrmEntity } from '../database/automation-trigger-subject.orm-entity';
import { AutomationWebhookOrmEntity } from '../database/automation-webhook.orm-entity';
import { AutomationWebhookRepository } from '../database/automation-webhook.repository';
import { AutomationEntity, type RevisionInput } from '../domain/automation.entity';
import type { AutomationTriggerProps } from '../domain/automation.types';
import { DEFAULT_PLATFORM_LIMITS } from '../domain/automation-limits.policy';
import { routineRunReportOf } from '../domain/routines/routine-run-report.policy';
import { AutomationRunEntity } from '../domain/runs/automation-run.entity';
import { triggerFromInput } from '../domain/triggers/trigger-config.policy';
import { AutomationRunResponseMapper } from '../dtos/automation-run-response.mapper';
import { SessionRunTarget } from '../infrastructure/session-run-target.adapter';
import { FindAutomationRunQuery } from '../queries/find-automation-run/find-automation-run.query';
import { FindAutomationRunQueryHandler } from '../queries/find-automation-run/find-automation-run.query-handler';
import { storedEvent as anExternalEvent } from './automation-rows.spec-support';

/**
 * The unit tests prove each handler decides from what it is handed. This
 * suite, against a real Postgres, proves the **caps hold under concurrency**
 * — that a tick counts the runs it has just queued, that concurrent events
 * for one workspace serialise on its firing lock, and that a tick and a burst
 * of events together never fire past the workspace's hourly cap — and that the runs list,
 * scoped on the run itself, answers the right totals and counts.
 */
describe('automations: firing under the caps, and the runs list (integration)', () => {
  let dataSource: DataSource;
  let automations: AutomationRepository;
  let runs: AutomationRunRepository;
  let settings: AutomationSettingsRepository;
  let tick: FireDueSchedulesCommandHandler;
  let events: FireEventTriggersCommandHandler;
  let organizationId: OrganizationId;
  let otherOrganizationId: OrganizationId;
  let projectId: ProjectId;
  let otherProjectId: ProjectId;
  let userId: UserId;
  let hostId: HostId;

  /**
   * No queue here: the outbox's transaction is the data source's own, a staged
   * dispatch inserts nothing, and there is no relay to wake.
   */
  const outbox = outboxServiceFake({
    transaction: <T>(work: (manager: EntityManager) => Promise<T>) => dataSource.transaction(work),
    stageJob: async () => undefined,
    stageJobs: async () => undefined,
    stageEvents: async () => undefined,
  });

  const scope = (overrides: Partial<AccessScope> = {}): AccessScope => ({
    ...emptyScope(userId, organizationId),
    ...overrides,
  });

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
        AutomationSettingsOrmEntity,
        AutomationWebhookOrmEntity,
      ],
      synchronize: false,
    });
    await dataSource.initialize();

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
    settings = new AutomationSettingsRepository(
      dataSource.getRepository(AutomationSettingsOrmEntity),
    );
    const limits = new AutomationLimitsResolver(settings, new ConfigService({}));
    tick = new FireDueSchedulesCommandHandler(automations, limits);
    const lookup = inboundEventLookupFake({
      findOne: async () => Some(anExternalEvent()),
    });
    // No session on any branch here: the bus's answer for `ownSessionGuard`.
    const queries = queryBusFake(async () => []);
    events = new FireEventTriggersCommandHandler(
      automations,
      runs,
      lookup,
      limits,
      new BranchSessionBotsResolver(queries),
      systemClock,
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = newId();
    otherOrganizationId = newId();
    userId = newId();
    hostId = newId();
    for (const [id, name] of [
      [organizationId, 'Acme'],
      [otherOrganizationId, 'Other'],
    ] as const) {
      await dataSource.query(
        `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, $2, $3)`,
        [id, name, `${name.toLowerCase()}-${id.slice(0, 8)}`],
      );
    }
    await dataSource.query(
      `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
       VALUES ($1, $2, $3, $4, $5, false)`,
      [userId, `${userId}@example.com`, 'Jordi', 'Jordi', 'Parra'],
    );
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, $3, $4, $5)`,
      [hostId, userId, 'devbox', 'key', randomUUID()],
    );
    projectId = await insertProject(organizationId, 'atlas');
    otherProjectId = await insertProject(otherOrganizationId, 'atlas');
  });

  async function insertProject(org: string, slug: string): Promise<ProjectId> {
    const id = newId<ProjectId>();
    await dataSource.query(
      `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, $3, $4)`,
      [id, org, slug, slug],
    );
    return id;
  }

  function hourly(minute: number): AutomationTriggerProps {
    return triggerFromInput(
      { source: 'schedule', frequency: 'hourly', hour: 0, minute, timezone: 'UTC' },
      minute,
    );
  }

  function prOpened(): AutomationTriggerProps {
    return triggerFromInput(
      {
        source: 'github',
        event: 'pr_opened',
        repositories: [101],
        filter: { op: 'equals', value: 'main' },
      },
      0,
    );
  }

  /** A run of the automation fired by hand at `at`, stored as firing. */
  async function fireByHand(routine: AutomationEntity, at: Date) {
    const run = AutomationRunEntity.fire(
      {
        organizationId,
        automationId: routine.id,
        revisionId: routine.revision.id,
        triggerId: routine.triggers[0].id,
        cause: 'manual',
        causeKey: `manual:${randomUUID()}`,
        causeSummary: { label: 'Run now', text: '', eventType: 'manual' },
        inboundEventId: null,
        scheduledFor: at,
        requestedByUserId: userId,
      },
      at,
    );
    await runs.insertFiring(run, 'correlation');
    return run;
  }

  async function createAutomation(
    triggers: AutomationTriggerProps[],
    overrides: {
      org?: OrganizationId;
      project?: ProjectId;
      maxRunsPerHour?: number;
      now?: Date;
      where?: Partial<Pick<RevisionInput, 'place' | 'hostId' | 'agent'>>;
    } = {},
  ): Promise<AutomationEntity> {
    const automation = AutomationEntity.createNew({
      organizationId: overrides.org ?? organizationId,
      projectId: overrides.project ?? projectId,
      ownerUserId: userId,
      name: `Automation ${randomUUID().slice(0, 6)}`,
      revision: {
        place: 'host',
        hostId,
        agent: 'claude-code',
        ...overrides.where,
        model: null,
        permission: 'auto',
        effort: null,
        prompt: 'Review it.',
        repositories: [
          { installationId: randomUUID(), githubRepoId: '101', fullName: 'acme/atlas' },
        ],
        createdByUserId: userId,
      },
      triggers,
      active: true,
      maxRunsPerHour: overrides.maxRunsPerHour ?? null,
      now: overrides.now ?? new Date(),
    });
    await automations.insert(automation);
    return automation;
  }

  /** Every schedule trigger of the workspace reached its slot a minute ago. */
  async function makeDue(org = organizationId): Promise<void> {
    await dataSource.query(
      `UPDATE "automation_trigger" SET "nextFireAt" = now() - interval '1 minute'
        WHERE "organizationId" = $1 AND "source" = 'schedule'`,
      [org],
    );
  }

  async function outcomes(org = organizationId) {
    const rows: { outcome: string; skipReason: string | null; count: string }[] =
      await dataSource.query(
        `SELECT "outcome", "skipReason", count(*) AS "count" FROM "automation_run"
          WHERE "organizationId" = $1 GROUP BY 1, 2`,
        [org],
      );
    return Object.fromEntries(
      rows.map((row) => [`${row.outcome}:${row.skipReason ?? ''}`, Number(row.count)]),
    );
  }

  async function storedEvent(externalId: string): Promise<string> {
    const [row]: { id: string }[] = await dataSource.query(
      `INSERT INTO "inbound_event"
         ("organizationId", "source", "externalId", "eventType", "subjectKind", "subjectRef", "occurredAt")
       VALUES ($1, 'github', $2, 'pr_opened', 'repository', '101', now()) RETURNING "id"`,
      [organizationId, externalId],
    );
    return row.id;
  }

  async function fireEvent(externalId: string): Promise<number> {
    return events.execute(
      new FireEventTriggersCommand({
        organizationId,
        inboundEventId: await storedEvent(externalId),
        source: 'github',
        eventType: 'pr_opened',
        subjectRef: '101',
        externalId,
        actorIsOwnApp: false,
        attributes: { baseBranch: 'main', authorAssociation: 'OWNER' },
      }),
    );
  }

  /** A run with the given outcome, and — for a dispatched one — its session and first turn. */
  async function run(
    automation: AutomationEntity,
    daysAgo: number,
    outcome: 'pending' | 'skipped' | 'expired' | 'dispatched',
    session: { state?: string; turn?: string; costUsd?: string } = {},
  ): Promise<void> {
    const createdAt = Time.now().subtract(Duration.days(daysAgo)).toDate();
    let sessionId: SessionId | null = null;
    if (outcome === 'dispatched') {
      sessionId = newId();
      await dataSource.query(
        `INSERT INTO "work_session"
           ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name", "slug",
            "agent", "state")
         VALUES ($1, $2, $3, $4, $5, 'run', $6, 'claude-code', $7)`,
        [
          sessionId,
          automation.organizationId,
          automation.target.kind === 'session' ? automation.target.projectId : null,
          userId,
          hostId,
          `run-${sessionId.slice(0, 8)}`,
          session.state ?? 'open',
        ],
      );
      if (session.turn) {
        await dataSource.query(
          `INSERT INTO "session_turn" ("organizationId", "sessionId", "seq", "origin", "state", "costUsd")
           VALUES ($1, $2, 1, 'automation', $3, $4)`,
          [automation.organizationId, sessionId, session.turn, session.costUsd ?? null],
        );
      }
    }
    await dataSource.query(
      `INSERT INTO "automation_run"
         ("organizationId", "automationId", "revisionId", "cause", "causeKey", "outcome",
          "skipReason", "sessionId", "dispatchedAt", "createdAt")
       VALUES ($1, $2, $3, 'manual', $4, $5, $6, $7, $8, $9)`,
      [
        automation.organizationId,
        automation.id,
        automation.revision.id,
        randomUUID(),
        outcome,
        outcome === 'skipped' ? 'workspace_rate_limited' : null,
        sessionId,
        outcome === 'dispatched' ? createdAt : null,
        createdAt,
      ],
    );
  }

  /** Runs of every status, `daysAgo`: two queued, three running (one waits on a person), then one each. */
  async function everyStatus(automation: AutomationEntity, daysAgo: number): Promise<void> {
    await run(automation, daysAgo, 'pending');
    await run(automation, daysAgo, 'dispatched', { turn: 'queued' });
    await run(automation, daysAgo, 'dispatched', { state: 'open' });
    await run(automation, daysAgo, 'dispatched', { turn: 'in_progress' });
    await run(automation, daysAgo, 'dispatched', { turn: 'requires_action' });
    await run(automation, daysAgo, 'dispatched', { state: 'resolved' });
    await run(automation, daysAgo, 'dispatched', { turn: 'failed' });
    await run(automation, daysAgo, 'dispatched', { turn: 'cancelled' });
    await run(automation, daysAgo, 'skipped');
    await run(automation, daysAgo, 'expired');
  }

  // What breaks this: a save that writes back the limits it did not name, as it
  // read them, over one saved meanwhile.
  it('saves two limits changed at the same moment, and keeps the ones neither named', async () => {
    const save = new UpdateAutomationSettingsCommandHandler(settings);
    await settings.upsert(organizationId, { overlap: 'queue' });

    await Promise.all([
      save.execute(
        new UpdateAutomationSettingsCommand({
          scope: scope(),
          input: { maxRunsPerWorkspaceHour: 7 },
        }),
      ),
      save.execute(
        new UpdateAutomationSettingsCommand({ scope: scope(), input: { liveRunsPerHost: 2 } }),
      ),
    ]);

    expect(await settings.find(organizationId)).toMatchObject({
      maxRunsPerWorkspaceHour: 7,
      liveRunsPerHost: 2,
      overlap: 'queue',
    });
  });

  describe('the tick', () => {
    it('does not fire past the workspace cap: the batch counts the runs it queued', async () => {
      await settings.upsert(organizationId, { maxRunsPerWorkspaceHour: 3 });
      for (let i = 0; i < 5; i += 1) await createAutomation([hourly(0)]);
      await makeDue();
      expect(await tick.execute(new FireDueSchedulesCommand({ now: new Date() }))).toBe(3);
      expect(await outcomes()).toEqual({ 'pending:': 3, 'skipped:workspace_rate_limited': 2 });
    });

    it('does not fire one automation past its own cap in one batch', async () => {
      await createAutomation([hourly(0), hourly(10), hourly(20)], { maxRunsPerHour: 2 });
      await makeDue();
      expect(await tick.execute(new FireDueSchedulesCommand({ now: new Date() }))).toBe(2);
      expect(await outcomes()).toEqual({ 'pending:': 2, 'skipped:automation_rate_limited': 1 });
    });
  });

  // What breaks this: a cap that forgets a firing once it is dispatched, or that
  // spends the hour on the ones that never started.
  describe('what an hour’s cap counts', () => {
    const usedTwice = async (maxRunsPerHour?: number): Promise<void> => {
      const automation = await createAutomation([prOpened()], { maxRunsPerHour });
      await run(automation, 0, 'dispatched');
      await run(automation, 0, 'dispatched');
      await run(automation, 0, 'skipped');
      await run(automation, 0, 'expired');
    };

    it('is the dispatched runs, and not the skipped or expired, for a tick', async () => {
      await settings.upsert(organizationId, { maxRunsPerWorkspaceHour: 3 });
      await usedTwice();
      for (let i = 0; i < 2; i += 1) await createAutomation([hourly(0)]);
      await makeDue();
      expect(await tick.execute(new FireDueSchedulesCommand({ now: new Date() }))).toBe(1);
    });

    it('is the same for an event, under the automation’s own cap', async () => {
      await usedTwice(3);
      expect(await fireEvent('pr-1')).toBe(1);
      expect(await fireEvent('pr-2')).toBe(0);
      expect(await outcomes()).toMatchObject({
        'pending:': 1,
        'skipped:automation_rate_limited': 1,
      });
    });
  });

  describe('the writes of a tick and of an edit', () => {
    const triggersOf = async (automation: AutomationEntity) =>
      (await automations.findOneByIdForSystem(automation.id)).unwrap().triggers;

    // What breaks this: a trigger left due, so the next tick fires it again, or
    // moved to another trigger's time; or an update per trigger while the
    // workspaces' locks are held.
    it('moves every trigger it fired to its own next time, in one update', async () => {
      const created = await Promise.all(
        [5, 20, 40].map((minute) => createAutomation([hourly(minute)])),
      );
      await makeDue();

      const statements = await sentStatements(() =>
        tick.execute(new FireDueSchedulesCommand({ now: new Date() })),
      );

      expect(
        statements.filter(({ sql }) => sql.startsWith('UPDATE "automation_trigger"')),
      ).toHaveLength(1);
      const next = await Promise.all(created.map(triggersOf));
      expect(next.map(([trigger]) => trigger?.nextFireAt?.getUTCMinutes())).toEqual([5, 20, 40]);
      expect(next.every(([trigger]) => (trigger?.nextFireAt?.getTime() ?? 0) > Date.now())).toBe(
        true,
      );
    });

    // What breaks this: a trigger's config, order or repositories written on
    // another, or left behind by an edit.
    it('stores the triggers of an edit whole and in order, in one upsert and one insert of subjects', async () => {
      const automation = await createAutomation([hourly(5), prOpened()]);
      const edited = (await automations.findOneByIdForSystem(automation.id)).unwrap();
      const wanted = [prOpened(), hourly(10), hourly(50)];
      edited.change({ triggers: wanted }, new Date());

      const statements = await sentStatements(async () => {
        expect(await automations.save(edited, edited.version)).toBe('saved');
      });

      const written = (table: string) =>
        statements.filter(({ sql }) => sql.startsWith(`INSERT INTO "${table}"`));
      expect(written('automation_trigger')).toHaveLength(1);
      expect(written('automation_trigger_subject')).toHaveLength(1);
      const stored = await triggersOf(automation);
      expect(stored.map(({ id: _, ...trigger }) => trigger)).toEqual(
        edited.triggers.map(({ id: _, ...trigger }) => trigger),
      );
      const subjects: unknown[] = await dataSource.query(
        `SELECT "triggerId", "subjectRef" FROM "automation_trigger_subject" WHERE "triggerId" = ANY($1)`,
        [stored.map((trigger) => trigger.id)],
      );
      expect(subjects).toEqual([{ triggerId: stored[0]?.id, subjectRef: '101' }]);
    });
  });

  // What breaks this: a row stamped by the database's clock, minutes off the
  // instant the pause, the settled run or the sweep was decided at.
  it('dates each row it writes by the instant the write was decided at', async () => {
    const decidedAt = new Date('2026-12-01T10:00:00Z');
    const stampsOf = async (id: string) => {
      const [stamps] = await dataSource.query(
        `SELECT a."updatedAt" AS automation, t."updatedAt" AS trigger, r."updatedAt" AS run,
                r."availableAt", a."createdAt" AS "automationCreated",
                t."createdAt" AS "triggerCreated", r."createdAt" AS "runCreated",
                v."createdAt" AS "revisionCreated"
           FROM "automation" a
           JOIN "automation_trigger" t ON t."automationId" = a."id"
           JOIN "automation_run" r ON r."automationId" = a."id"
           JOIN "automation_revision" v ON v."id" = a."currentRevisionId"
          WHERE a."id" = $1`,
        [id],
      );
      return stamps;
    };
    const createdAt = new Date('2026-11-01T09:00:00Z');
    const firedAt = new Date('2026-11-01T10:00:00Z');
    const automation = await createAutomation([hourly(0)], { now: createdAt });
    const pending = await fireByHand(automation, firedAt);
    expect(await stampsOf(automation.id)).toMatchObject({
      automation: createdAt,
      automationCreated: createdAt,
      revisionCreated: createdAt,
      trigger: createdAt,
      triggerCreated: createdAt,
      run: firedAt,
      runCreated: firedAt,
    });

    await runs.restageStalled({
      staleBefore: new Date('2026-11-01T10:00:01Z'),
      now: decidedAt,
      batch: 100,
    });
    expect(await stampsOf(automation.id)).toMatchObject({ run: decidedAt, availableAt: decidedAt });

    const later = new Date('2026-12-01T10:05:00Z');
    pending.skip('paused', later);
    await runs.save(pending, 'correlation');
    const stored = (await automations.findOneByIdForSystem(automation.id)).unwrap();
    // The run-limit sweep's read, by many ids at once: whole, and only those there are.
    const several = await automations.findManyByIdForSystem([automation.id, randomUUID()]);
    expect(several.map(({ id, triggers }) => [id, triggers.length])).toEqual([
      [automation.id, stored.triggers.length],
    ]);
    stored.pause('user', later);
    await automations.save(stored, stored.version);
    expect(await stampsOf(automation.id)).toMatchObject({
      automation: later,
      trigger: later,
      run: later,
    });
  });

  describe('a pause nobody asked for by hand', () => {
    it('is refused, not dropped, when an edit was saved since the automation was read', async () => {
      const { id } = await createAutomation([hourly(5)]);
      const read = async () => (await automations.findOneByIdForSystem(id)).unwrap();
      const pausing = await read();
      const editing = await read();
      editing.change({ name: 'Renamed' }, new Date());
      expect(await automations.save(editing, editing.version)).toBe('saved');

      pausing.pause('host_unpaired', new Date());
      // Regression: the lost pause resolved, so the event that owed it was never delivered again.
      await expect(automations.saveForSystem(pausing)).rejects.toMatchObject({
        code: 'GENERIC.VERSION_CONFLICT',
      });
      expect(await read()).toMatchObject({ name: 'Renamed', isPaused: false });

      const again = await read();
      again.pause('host_unpaired', new Date());
      await automations.saveForSystem(again);
      expect((await read()).pausedReason).toBe('host_unpaired');
    });
  });

  describe("a host's slots", () => {
    const pendingRun = async (
      automation: AutomationEntity,
      besides: string | null = null,
    ): Promise<string> => {
      await run(automation, 0, 'pending');
      const [row]: { id: string }[] = await dataSource.query(
        `SELECT "id" FROM "automation_run"
          WHERE "automationId" = $1 AND "outcome" = 'pending' AND "id" IS DISTINCT FROM $2`,
        [automation.id, besides],
      );
      return row.id;
    };
    const claim = async (
      automation: AutomationEntity,
      runId: string,
      liveFor = Duration.days(1),
      host: HostId | null = hostId,
    ) => {
      const now = new Date();
      return runs.claimSlot({
        runId,
        automationId: automation.id,
        revisionId: automation.revision.id,
        hostId: host,
        liveRunsPerHost: 2,
        liveSince: Time.fromDate(now).subtract(liveFor).toDate(),
        claimFloor: Time.fromDate(now).subtract(Duration.hours(1)).toDate(),
        now,
      });
    };

    it('gives out no more than the host has, to claims made at once and to one retried', async () => {
      const waiting = await Promise.all(
        Array.from({ length: 6 }, async () => {
          const automation = await createAutomation([hourly(0)]);
          return { automation, runId: await pendingRun(automation) };
        }),
      );
      const answers = await Promise.all(
        waiting.map(({ automation, runId }) => claim(automation, runId)),
      );
      expect(answers.filter(Boolean)).toHaveLength(2);
      const refused = waiting[answers.indexOf(false)];
      if (!refused) throw new Error('four of the six are refused');
      expect(await claim(refused.automation, refused.runId)).toBe(false);
    });

    // What breaks this: a run whose agent waits on a person read as over, so its
    // host is given one more than it has places for.
    it('keeps the place of a run whose agent waits on a person, and frees it once the turn ends', async () => {
      for (let n = 0; n < 2; n += 1) {
        await run(await createAutomation([hourly(0)]), 0, 'dispatched', {
          turn: 'requires_action',
        });
      }
      const automation = await createAutomation([hourly(0)]);
      const runId = await pendingRun(automation);
      expect(await claim(automation, runId)).toBe(false);

      await dataSource.query(
        `UPDATE "session_turn" SET "state" = 'completed' WHERE "organizationId" = $1`,
        [organizationId],
      );
      expect(await claim(automation, runId)).toBe(true);
    });

    /**
     * Two runs of one automation claimed at once: each run's row is held until
     * Postgres has both claims waiting, so whatever each one counted, it counted
     * before the other was written.
     */
    const claimTogether = async (
      claims: { automation: AutomationEntity; runId: string; host?: HostId | null }[],
    ): Promise<boolean[]> => {
      const holder = dataSource.createQueryRunner();
      await holder.startTransaction();
      let answers: Promise<boolean>[] = [];
      try {
        await holder.query(`SELECT 1 FROM "automation_run" WHERE "id" = ANY($1) FOR UPDATE`, [
          claims.map(({ runId }) => runId),
        ]);
        answers = claims.map(({ automation, runId, host }) =>
          claim(automation, runId, Duration.days(1), host),
        );
        await expect
          .poll(() => sessionsWaitingForALock(dataSource), { timeout: 10_000 })
          .toBe(claims.length);
      } finally {
        await holder.rollbackTransaction();
        await holder.release();
      }
      return Promise.all(answers);
    };

    // What breaks this: a claim that weighs only the host's places, so two runs of
    // an automation set to wait for the one before start side by side.
    it('gives one of two runs of an automation its slot, though the host has room for both', async () => {
      const automation = await createAutomation([hourly(0)]);
      const first = await pendingRun(automation);
      const second = await pendingRun(automation, first);

      const answers = await claimTogether([
        { automation, runId: first },
        { automation, runId: second },
      ]);

      expect([...answers].sort()).toEqual([false, true]);
      const [refused] = [first, second].filter((_, index) => !answers[index]);
      expect(await claim(automation, refused)).toBe(false);
      // A claim that never became a session gives the slot back once it is stale.
      await dataSource.query(
        `UPDATE "automation_run" SET "claimedAt" = now() - interval '2 hours'
          WHERE "automationId" = $1 AND "claimedAt" IS NOT NULL`,
        [automation.id],
      );
      expect(await claim(automation, refused)).toBe(true);
    });

    // What breaks this: a lock of each automation alone, which lets two of them
    // count the host's places at once and both take the last.
    it('gives the host’s last place to one of several automations that ask at once', async () => {
      const claims: { automation: AutomationEntity; runId: string }[] = [];
      for (let n = 0; n < 3; n += 1) {
        const automation = await createAutomation([hourly(0)]);
        claims.push({ automation, runId: await pendingRun(automation) });
      }

      const answers = await claimTogether(claims);

      expect([...answers].sort()).toEqual([false, true, true]);
    });

    // What breaks this: a lock of the host alone, when an edit moved the automation
    // between the two runs reading it.
    it('gives one of two runs its slot when each would start in another place', async () => {
      const automation = await createAutomation([hourly(0)]);
      const first = await pendingRun(automation);
      const second = await pendingRun(automation, first);

      const answers = await claimTogether([
        { automation, runId: first, host: hostId },
        { automation, runId: second, host: null },
      ]);

      expect([...answers].sort()).toEqual([false, true]);
    });

    // What breaks this: one lock for every dispatch, so an automation whose claim
    // hangs holds up every other one on every other host.
    it('lets an automation on another host claim while one automation’s claim holds its locks', async () => {
      const held = await createAutomation([hourly(0)]);
      const heldRun = await pendingRun(held);
      const other = await createAutomation([hourly(0)]);
      const otherRun = await pendingRun(other);
      const holder = dataSource.createQueryRunner();
      await holder.startTransaction();
      const waiting: Promise<boolean>[] = [];
      try {
        // The held automation's claim takes its locks, then stops at its run's row.
        await holder.query(`SELECT 1 FROM "automation_run" WHERE "id" = $1 FOR UPDATE`, [heldRun]);
        waiting.push(claim(held, heldRun));
        await expect.poll(() => sessionsWaitingForALock(dataSource), { timeout: 10_000 }).toBe(1);

        expect(await claim(other, otherRun, Duration.days(1), newId())).toBe(true);
        // On the host of the one held, it waits its turn, and finds both places taken.
        const next = await createAutomation([hourly(0)]);
        waiting.push(claim(next, await pendingRun(next)));
        await expect.poll(() => sessionsWaitingForALock(dataSource), { timeout: 10_000 }).toBe(2);
      } finally {
        await holder.rollbackTransaction();
        await holder.release();
      }
      expect(await Promise.all(waiting)).toEqual([true, false]);
    });

    // What breaks this: the count, taken under the automation's lock and its host's before every
    // dispatch, reading every run ever kept; or a run dispatched since the
    // claims' floor missed because the live window is the shorter one.
    it('counts from the live and claimed runs’ own indexes, whichever window is longer', async () => {
      const automation = await createAutomation([hourly(0)]);
      for (const minutesAgo of [30, 40]) {
        const live = await createAutomation([hourly(0)]);
        await run(live, minutesAgo / (24 * 60), 'dispatched', { turn: 'in_progress' });
        await dataSource.query(
          `UPDATE "automation_run" SET "claimedAt" = "dispatchedAt" WHERE "automationId" = $1`,
          [live.id],
        );
      }
      const runId = await pendingRun(automation);

      let claimed = true;
      const statements = await sentStatements(async () => {
        claimed = await claim(automation, runId, Duration.minutes(1));
      });
      expect(claimed).toBe(false);

      const count = statements.find(({ sql }) => sql.startsWith('SELECT count(*) FILTER'));
      if (!count) throw new Error('the claim counts first');
      const plan = await planOf(dataSource, count);
      expect(plan).toContain('IDX_automation_run_dispatched');
      // Both are partial on the pending runs, and a table this small has either.
      expect(plan).toMatch(/IDX_automation_run_(claimed|pending)/);
    });
  });

  describe('event firing', () => {
    it('does not overshoot the cap under concurrent events', async () => {
      await settings.upsert(organizationId, { maxRunsPerWorkspaceHour: 3 });
      for (let i = 0; i < 6; i += 1) await createAutomation([prOpened()]);
      const queued = await Promise.all(
        Array.from({ length: 6 }, (_, i) => fireEvent(`delivery-${i}-${randomUUID()}`)),
      );
      expect(queued.reduce((sum, count) => sum + count, 0)).toBe(3);
      expect(await outcomes()).toEqual({ 'pending:': 3, 'skipped:workspace_rate_limited': 33 });
    });

    it('a tick and a burst of events together never exceed the workspace cap', async () => {
      await settings.upsert(organizationId, { maxRunsPerWorkspaceHour: 4 });
      for (let i = 0; i < 3; i += 1) await createAutomation([hourly(0)]);
      for (let i = 0; i < 3; i += 1) await createAutomation([prOpened()]);
      await makeDue();
      await Promise.all([
        tick.execute(new FireDueSchedulesCommand({ now: new Date() })),
        ...Array.from({ length: 4 }, (_, i) => fireEvent(`burst-${i}-${randomUUID()}`)),
      ]);
      const counted = await outcomes();
      expect(counted['pending:']).toBe(4);
      expect(counted['skipped:workspace_rate_limited']).toBe(3 + 4 * 3 - 4);
    });
  });

  describe('the runs list', () => {
    // Regression: the text `numeric(12,6)` comes back as sent on the wire, a
    // cost nobody reported sent as 0, or a digit of a stored one lost.
    it("answers each run's stored cost as the number it always has", async () => {
      const automation = await createAutomation([hourly(0)]);
      const costs = ['0.42', '0.000001', '999999.999999', '0', undefined];
      for (const costUsd of costs) {
        await run(automation, 1, 'dispatched', { turn: 'completed', costUsd });
      }
      const since = Time.now().subtract(Duration.days(2)).toDate();
      const { items } = await runs.page(scope(), { since }, 1, 10);
      const sent = items.map((item) =>
        JSON.stringify(new AutomationRunResponseMapper().toResponse(item).turn),
      );
      const turn = (costUsd: string) =>
        `{"state":"completed","exitCode":null,"result":null,"failureDetail":null,"costUsd":${costUsd},"permissionDenials":0,"prompt":null}`;
      expect(sent.sort()).toEqual(
        ['0.42', '0.000001', '999999.999999', '0', 'null'].map(turn).sort(),
      );
    });

    it('answers the same page, total and counts, bounded by the window and the workspace', async () => {
      const first = await createAutomation([hourly(0)]);
      const secondProjectId = await insertProject(organizationId, 'mobile');
      const second = await createAutomation([hourly(0)], { project: secondProjectId });
      const foreign = await createAutomation([hourly(0)], {
        org: otherOrganizationId,
        project: otherProjectId,
      });
      await everyStatus(first, 1);
      await everyStatus(first, 20);
      await everyStatus(first, 35); // outside the window
      await everyStatus(second, 2);
      await everyStatus(foreign, 1); // another workspace
      const since = Time.now().subtract(Duration.days(30)).toDate();
      // Each `everyStatus` in the window lists eight: queued 2, running 3,
      // completed 1, failed 1, cancelled 1; skipped and expired only when asked.
      const listed = await runs.page(scope(), { since }, 1, 10);
      expect(listed.total).toBe(3 * 8);
      expect(listed.items).toHaveLength(10);
      expect(listed.counts).toEqual({ all: 24, completed: 3, failed: 3, running: 15 });
      const last = await runs.page(scope(), { since }, 3, 10);
      expect(last.items).toHaveLength(4);

      const skipped = await runs.page(scope(), { since, statuses: ['skipped'] }, 1, 10);
      expect(skipped.total).toBe(3);
      expect(skipped.items.every((item) => item.status === 'skipped')).toBe(true);
      expect(skipped.counts.all).toBe(24);

      const byAutomation = await runs.page(scope(), { since, automationId: first.id }, 1, 10);
      expect(byAutomation.total).toBe(16);
      expect(byAutomation.counts).toEqual({ all: 16, completed: 2, failed: 2, running: 10 });

      const byProject = await runs.page(scope(), { since, projectId: secondProjectId }, 1, 10);
      expect(byProject.total).toBe(8);
      expect(byProject.items.every((item) => item.automationId === second.id)).toBe(true);
    });

    // The console's picked days: a period that ends before today. What breaks
    // it: the list reading up to now, so a past week also shows this week's runs.
    it('reads only the runs before `until` when a period ends in the past', async () => {
      const first = await createAutomation([hourly(0)]);
      await everyStatus(first, 1);
      await everyStatus(first, 10);
      await everyStatus(first, 20);
      const listed = await runs.page(
        scope(),
        {
          since: Time.now().subtract(Duration.days(15)).toDate(),
          until: Time.now().subtract(Duration.days(5)).toDate(),
        },
        1,
        10,
      );
      expect(listed.total).toBe(8);
      expect(listed.counts.all).toBe(8);
    });

    // Analytics' Automations chart. What breaks it: a run counted on UTC's day
    // rather than the reader's, a skipped run without its reason, or another
    // workspace's runs counted in.
    it("counts each day's runs by status and skip reason, on the reader's calendar day", async () => {
      const mine = await createAutomation([hourly(0)]);
      const foreign = await createAutomation([hourly(0)], {
        org: otherOrganizationId,
        project: otherProjectId,
      });
      await everyStatus(mine, 0);
      await everyStatus(foreign, 0);
      await dataSource.query(
        `UPDATE automation_run SET "createdAt" = '2026-11-30T20:00:00Z' WHERE "automationId" = ANY($1)`,
        [[mine.id, foreign.id]],
      );
      const counted = (from: string, to: string, timeZone: string) =>
        runs.countsByDay(scope(), { from, to, timeZone });

      expect(await counted('2026-11-30', '2026-11-30', 'Asia/Tokyo')).toEqual([]);
      const tokyo = await counted('2026-12-01', '2026-12-01', 'Asia/Tokyo');
      expect(tokyo.every((row) => row.day === '2026-12-01' && row.automationId === mine.id)).toBe(
        true,
      );
      expect(
        Object.fromEntries(tokyo.map((row) => [`${row.status}:${row.skipReason ?? ''}`, row.runs])),
      ).toEqual({
        'queued:': 2,
        'running:': 3,
        'completed:': 1,
        'failed:': 1,
        'cancelled:': 1,
        'skipped:workspace_rate_limited': 1,
        'expired:': 1,
      });
      expect(tokyo[0]).toMatchObject({ runTarget: 'session', botId: null, deleted: false });
      expect(await counted('2026-11-30', '2026-11-30', 'UTC')).toHaveLength(7);
    });

    it('a bypass scope reaches every workspace, and a scope with none reaches nothing', async () => {
      const mine = await createAutomation([hourly(0)]);
      const foreign = await createAutomation([hourly(0)], {
        org: otherOrganizationId,
        project: otherProjectId,
      });
      await run(mine, 1, 'pending');
      await run(foreign, 1, 'pending');
      const since = Time.now()
        .subtract(Duration.days(1).plus(Duration.hours(1)))
        .toDate();
      const everyone = await runs.page(
        scope({ bypass: true, organizationId: null }),
        { since, statuses: ['queued'] },
        1,
        100,
      );
      const ids = everyone.items.map((item) => item.automationId);
      expect(ids).toEqual(expect.arrayContaining([mine.id, foreign.id]));
      const nobody = await runs.page(scope({ organizationId: null }), { since }, 1, 10);
      expect(nobody.total).toBe(0);
      expect(nobody.items).toEqual([]);
    });
  });

  // The console used to read every automation and filter, count and slice it
  // in the browser; the API now answers one page and the counts around it.
  describe('the automations list', () => {
    const named = async (
      name: string,
      triggers: AutomationTriggerProps[],
      overrides: { org?: OrganizationId; project?: ProjectId; paused?: boolean } = {},
    ) => {
      const automation = await createAutomation(triggers, overrides);
      await dataSource.query(
        `UPDATE automation
            SET name = $2,
                "pausedAt" = CASE WHEN $3 THEN now() END,
                "pausedReason" = CASE WHEN $3 THEN 'user' END
          WHERE id = $1`,
        [automation.id, name, overrides.paused ?? false],
      );
      return automation;
    };
    const names = (page: { items: AutomationEntity[] }) => page.items.map((row) => row.name);
    const sessions = (
      filter: Partial<Parameters<AutomationRepository['page']>[1]>,
      page = 1,
      limit = 25,
    ) =>
      automations.page(
        scope(),
        { runTarget: 'session', status: 'all', ...filter },
        { page, limit },
      );

    it('pages oldest first, with the total and every status counted past the page', async () => {
      await named('First', [hourly(1)]);
      await named('Second', [prOpened()]);
      await named('Third', [hourly(3)], { paused: true });
      await named('Elsewhere', [hourly(4)], { org: otherOrganizationId, project: otherProjectId });

      const first = await sessions({}, 1, 2);
      expect(names(first)).toEqual(['First', 'Second']);
      expect(first.total).toBe(3);
      expect(first.counts).toEqual({ all: 3, active: 2, paused: 1 });
      expect(names(await sessions({}, 2, 2))).toEqual(['Third']);
      expect(names(await sessions({}, 3, 2))).toEqual([]);

      // The pills count under the other filters and before the status, so a
      // pill says what picking it would show.
      const paused = await sessions({ status: 'paused' });
      expect(names(paused)).toEqual(['Third']);
      expect(paused.total).toBe(1);
      expect(paused.counts).toEqual({ all: 3, active: 2, paused: 1 });
      const github = await sessions({ trigger: 'github' });
      expect(names(github)).toEqual(['Second']);
      expect(github.counts).toEqual({ all: 1, active: 1, paused: 0 });
    });

    it("narrows to a project, and searches the name and its project's, literally", async () => {
      const other = await insertProject(organizationId, 'beacon');
      await named('Nightly 100% build', [hourly(1)]);
      await named('Deploy', [hourly(2)], { project: other });
      await named('Nightly_report', [hourly(3)], { project: other });

      expect(names(await sessions({ projectId: other }))).toEqual(['Deploy', 'Nightly_report']);
      // `%` and `_` are characters, not wildcards that would match every name.
      expect(names(await sessions({ q: '%' }))).toEqual(['Nightly 100% build']);
      expect(names(await sessions({ q: '_' }))).toEqual(['Nightly_report']);
      expect(names(await sessions({ q: 'BEACON' }))).toEqual(['Deploy', 'Nightly_report']);
      expect((await sessions({ q: 'nothing like it' })).total).toBe(0);
    });

    it('offers as facets the projects and trigger sources some live automation has', async () => {
      const other = await insertProject(organizationId, 'beacon');
      await named('Hourly', [hourly(1)]);
      await named('On a pull request', [prOpened()], { project: other });
      const gamma = await insertProject(organizationId, 'gamma');
      const gone = await named('Deleted', [hourly(2)], { project: gamma });
      await dataSource.query(`UPDATE automation SET "deletedAt" = now() WHERE id = $1`, [gone.id]);
      await named('Elsewhere', [hourly(4)], { org: otherOrganizationId, project: otherProjectId });

      const facets = await automations.facets(scope(), 'session');
      expect([...facets.owners].sort()).toEqual([projectId, other].sort());
      expect(facets.sources).toEqual(['schedule', 'github']);
      expect(await automations.facets(scope(), 'bot')).toEqual({ owners: [], sources: [] });
    });
  });

  describe('the run-limit sweep', () => {
    it('a zombie run no longer blocks the sweep', async () => {
      const automation = await createAutomation([hourly(0)]);
      const zombies = 250;
      await dataSource.query(
        `WITH sessions AS (
           INSERT INTO "work_session"
             ("organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent", "state")
           SELECT $1, $2, $3, $4, 'zombie', 'zombie-' || n, 'claude-code', 'open'
             FROM generate_series(1, $6::int) AS n
           RETURNING "id"
         )
         INSERT INTO "automation_run"
           ("organizationId", "automationId", "revisionId", "cause", "causeKey", "outcome",
            "sessionId", "dispatchedAt", "createdAt")
         SELECT $1, $5, $7, 'manual', gen_random_uuid()::text, 'dispatched', "id",
                now() - interval '10 hours', now() - interval '10 hours'
           FROM sessions`,
        [organizationId, projectId, userId, hostId, automation.id, zombies, automation.revision.id],
      );
      await run(automation, 2 / 24, 'dispatched', { state: 'open' });
      const now = Time.now();
      const live = await runs.findLiveDispatchedBefore(
        now.subtract(Duration.minutes(1)).toDate(),
        now.subtract(Duration.hours(7)).toDate(),
        200,
      );
      const mine = live.filter((candidate) => candidate.automationId === automation.id);
      expect(mine).toHaveLength(1);
      expect(now.since(Time.fromDate(mine[0].dispatchedAt)).toHours()).toBeLessThan(3);
    });
  });

  describe('bot routines', () => {
    async function insertBot(org = organizationId): Promise<BotId> {
      const id = newId<BotId>();
      await dataSource.query(
        `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Ava')`,
        [id, org],
      );
      return id;
    }

    /** A routine of a new bot, stored, with the bot's console chat every turn but a channel's runs in. */
    async function insertBotRoutine(name: string, prompt: string, minute: number) {
      const botId = await insertBot();
      const routine = AutomationEntity.createRoutine({
        organizationId,
        ownerUserId: userId,
        botId,
        name,
        prompt,
        triggers: [hourly(minute)],
        active: true,
        credentialScopes: null,
        now: new Date(),
      });
      await automations.insert(routine);
      await dataSource.query(
        `INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
         VALUES ($2, $1, $2, 'console') ON CONFLICT (id) DO NOTHING`,
        [organizationId, botId],
      );
      return { botId, routine };
    }

    it("stores a routine with no project and no host, and reads it back as its bot's", async () => {
      const botId = await insertBot();
      const routine = AutomationEntity.createRoutine({
        organizationId,
        ownerUserId: userId,
        botId,
        name: 'Morning PR digest',
        prompt: 'List the open pull requests.',
        triggers: [hourly(5)],
        active: true,
        credentialScopes: ['automations:read'],
        now: new Date(),
      });
      await automations.insert(routine);

      const read = (await automations.findOneById(scope(), routine.id)).unwrap();
      expect(read).toMatchObject({ runTarget: 'bot' });
      expect(read.target).toMatchObject({ kind: 'bot', botId });
      expect(read.target).not.toHaveProperty('projectId');
      expect(read.revision).toMatchObject({ kind: 'bot', prompt: 'List the open pull requests.' });
      expect(read.target).toMatchObject({ credentialScopes: ['automations:read'] });
      // The console's list is session automations'; the bot's list is its
      // routines, and the workspace's routines are every bot's and nothing else.
      const ids = (rows: { id: string }[]) => rows.map((automation) => automation.id);
      const page = { page: 1, limit: 100 };
      const sessions = await automations.page(
        scope(),
        { runTarget: 'session', status: 'all' },
        page,
      );
      expect(ids(sessions.items)).not.toContain(routine.id);
      expect(ids(await automations.findRoutinesOfBot(scope(), botId))).toEqual([routine.id]);
      const everyRoutine = await automations.page(
        scope(),
        { runTarget: 'bot', status: 'all' },
        page,
      );
      expect(ids(everyRoutine.items)).toContain(routine.id);
      expect(everyRoutine.items.every((automation) => automation.runTarget === 'bot')).toBe(true);
    });

    // Analytics' Automations chart. What breaks it: a routine's runs counted
    // as a session automation's, or without the bot they are of.
    it("counts a routine's runs as its bot's", async () => {
      const { botId, routine } = await insertBotRoutine('Digest', 'List them.', 5);
      await fireByHand(routine, new Date('2026-12-01T10:00:00Z'));

      const counted = await runs.countsByDay(scope(), {
        from: '2026-12-01',
        to: '2026-12-01',
        timeZone: 'UTC',
      });

      expect(counted.filter((row) => row.automationId === routine.id)).toEqual([
        expect.objectContaining({ day: '2026-12-01', runTarget: 'bot', botId, runs: 1 }),
      ]);
    });

    // The chat's panel asks for the two soonest: sorting in the browser needed
    // every routine, and a routine with no slot to come would take a place.
    it("lists a bot's routines by next run, only the ones with a run coming or paused", async () => {
      const { botId, routine: later } = await insertBotRoutine('Later', 'Later.', 50);
      const secondsOn = (seconds: number) =>
        Time.fromDate(later.createdAt).add(Duration.seconds(seconds)).toDate();
      const sooner = AutomationEntity.createRoutine({
        organizationId,
        ownerUserId: userId,
        botId,
        name: 'Sooner',
        prompt: 'Sooner.',
        triggers: [hourly(10)],
        active: true,
        credentialScopes: null,
        now: secondsOn(1),
      });
      const paused = AutomationEntity.createRoutine({
        organizationId,
        ownerUserId: userId,
        botId,
        name: 'Paused',
        prompt: 'Paused.',
        triggers: [hourly(20)],
        active: false,
        credentialScopes: null,
        now: secondsOn(2),
      });
      const hookOnly = AutomationEntity.createRoutine({
        organizationId,
        ownerUserId: userId,
        botId,
        name: 'Hook',
        prompt: 'Hook.',
        triggers: [triggerFromInput({ source: 'webhook', event: 'webhook_received' }, 0)],
        active: true,
        credentialScopes: null,
        now: secondsOn(3),
      });
      for (const routine of [sooner, paused, hookOnly]) await automations.insert(routine);
      await dataSource.query(
        `UPDATE automation_trigger SET "nextFireAt" = now() + ($2 || ' minutes')::interval
          WHERE "automationId" = $1`,
        [sooner.id, '5'],
      );
      await dataSource.query(
        `UPDATE automation_trigger SET "nextFireAt" = now() + ($2 || ' minutes')::interval
          WHERE "automationId" = $1`,
        [later.id, '50'],
      );

      const next = (page: number, limit: number) =>
        automations.page(
          scope(),
          { runTarget: 'bot', botId, status: 'all', order: 'next' },
          { page, limit },
        );
      const first = await next(1, 2);
      expect(first.items.map((routine) => routine.name)).toEqual(['Sooner', 'Later']);
      expect(first.total).toBe(3);
      expect((await next(2, 2)).items.map((routine) => routine.name)).toEqual(['Paused']);
      const created = await automations.page(
        scope(),
        { runTarget: 'bot', botId, status: 'all' },
        { page: 1, limit: 10 },
      );
      expect(created.items.map((routine) => routine.name)).toEqual([
        'Later',
        'Sooner',
        'Paused',
        'Hook',
      ]);
    });

    it('refuses a routine without its bot, and a session automation without its project', async () => {
      await expect(
        dataSource.query(`UPDATE automation SET "botId" = NULL WHERE "runTarget" = 'bot'`),
      ).rejects.toThrow(/CHK_automation_bot_target/);
      await expect(
        dataSource.query(`UPDATE automation SET "projectId" = NULL WHERE "runTarget" = 'session'`),
      ).rejects.toThrow(/CHK_automation_session_project/);
    });

    it('goes with its bot: deleting the bot deletes its routines', async () => {
      const botId = await insertBot();
      const routine = AutomationEntity.createRoutine({
        organizationId,
        ownerUserId: userId,
        botId,
        name: 'Nightly check-in',
        prompt: 'Check in.',
        triggers: [hourly(7)],
        active: true,
        credentialScopes: null,
        now: new Date(),
      });
      await automations.insert(routine);
      await dataSource.query(`DELETE FROM bot WHERE id = $1`, [botId]);
      expect((await automations.findOneByIdForSystem(routine.id)).isNone()).toBe(true);
    });

    it('drops its webhook URL in the same save that drops its webhook trigger, and keeps it otherwise', async () => {
      const botId = await insertBot();
      const webhook = triggerFromInput({ source: 'webhook', event: 'webhook_received' }, 0);
      const routine = AutomationEntity.createRoutine({
        organizationId,
        ownerUserId: userId,
        botId,
        name: 'Deploy watch',
        prompt: 'Say whether it failed.',
        triggers: [webhook],
        active: true,
        credentialScopes: null,
        now: new Date(),
      });
      await automations.insert(routine);
      const webhooks = new AutomationWebhookRepository(
        dataSource.getRepository(AutomationWebhookOrmEntity),
      );
      await webhooks.issue({
        organizationId,
        automationId: routine.id,
        tokenHash: 'a'.repeat(64),
        tokenPrefix: 'owh_aaaaaa',
        signingSecretSealed: null,
        issuedVerified: true,
        issuedAt: new Date(),
      });
      const views = () => webhooks.findViews(organizationId, [routine.id]);

      // An edit that keeps the webhook trigger (a new id, as every edit gives) keeps the URL.
      const kept = (await automations.findOneByIdForSystem(routine.id)).unwrap();
      kept.change({ triggers: [webhook, hourly(5)] }, new Date());
      expect(await automations.save(kept, kept.version)).toBe('saved');
      expect((await views()).has(routine.id)).toBe(true);

      const dropped = (await automations.findOneByIdForSystem(routine.id)).unwrap();
      dropped.change({ triggers: [hourly(5)] }, new Date());
      expect(await automations.save(dropped, dropped.version)).toBe('saved');
      expect((await views()).has(routine.id)).toBe(false);
    });

    // Pre-account squatting on a deployment that delivered no email when the
    // URL was issued: the squatter's URL starts runs with no sign-in.
    // Regression: it survived the real owner's password reset.
    it('loses on a password reset the URLs issued from an unverified address, up to the reset', async () => {
      const botId = await insertBot();
      const routineWith = async (name: string) => {
        const routine = AutomationEntity.createRoutine({
          organizationId,
          ownerUserId: userId,
          botId,
          name,
          prompt: 'Say whether it failed.',
          triggers: [triggerFromInput({ source: 'webhook', event: 'webhook_received' }, 0)],
          active: true,
          credentialScopes: null,
          now: new Date(),
        });
        await automations.insert(routine);
        return routine.id;
      };
      const webhooks = new AutomationWebhookRepository(
        dataSource.getRepository(AutomationWebhookOrmEntity),
      );
      const resetAt = new Date('2026-12-01T10:00:00.000Z');
      const justAfter = new Date('2026-12-01T10:00:00.001Z');
      const issue = (
        automationId: AutomationId,
        hash: string,
        issuedVerified: boolean,
        issuedAt = resetAt,
      ) =>
        webhooks.issue({
          organizationId,
          automationId,
          tokenHash: hash.repeat(64),
          tokenPrefix: `owh_${hash.repeat(6)}`,
          signingSecretSealed: null,
          issuedVerified,
          issuedAt,
        });
      const squatted = await routineWith('Squatted watch');
      const proven = await routineWith('Proven watch');
      const later = await routineWith('Issued after the reset');
      await issue(squatted, 'b', false);
      await issue(proven, 'c', true);
      // A re-issue records the address as it is at the re-issue.
      await issue(proven, 'd', true);
      // Issued before the reset too, and again just after it: the last issue counts.
      await issue(later, 'f', false);
      await issue(later, 'e', false, justAfter);
      const handler = new PasswordResetRevokesWebhooksDomainEventHandler(
        workspaceLookupFake({ ownedBy: async () => [organizationId] }),
        webhooks,
      );
      await handler.handle({ userId, resetAt: resetAt.toISOString() });

      const left = await webhooks.findViews(organizationId, [squatted, proven, later]);
      expect([...left.keys()].sort()).toEqual([proven, later].sort());
      expect(left.get(later)?.issuedAt).toEqual(justAfter);
      // Delivered again, it takes nothing more.
      await handler.handle({ userId, resetAt: resetAt.toISOString() });
      expect((await webhooks.findViews(organizationId, [proven, later])).size).toBe(2);
      // A workspace the account does not own is not touched.
      const none = new PasswordResetRevokesWebhooksDomainEventHandler(
        workspaceLookupFake({ ownedBy: async () => [] }),
        webhooks,
      );
      await none.handle({ userId, resetAt: new Date().toISOString() });
      expect((await webhooks.findViews(organizationId, [later])).size).toBe(1);
    });

    it('takes the scopes of the credential behind an edit, and keeps them through a pause', async () => {
      const botId = await insertBot();
      const routine = AutomationEntity.createRoutine({
        organizationId,
        ownerUserId: userId,
        botId,
        name: 'Weekly review',
        prompt: 'Review the week.',
        triggers: [hourly(9)],
        active: true,
        credentialScopes: null,
        now: new Date(),
      });
      await automations.insert(routine);

      const edited = (await automations.findOneById(scope(), routine.id)).unwrap();
      edited.reviseRoutine(
        { prompt: 'Review the week, briefly.', credentialScopes: ['automations:read'] },
        userId,
        new Date(),
      );
      expect(await automations.save(edited, edited.version)).toBe('saved');
      const paused = (await automations.findOneById(scope(), routine.id)).unwrap();
      expect(paused.target).toMatchObject({ credentialScopes: ['automations:read'] });
      paused.pause('user', new Date());
      expect(await automations.save(paused, paused.version)).toBe('saved');
      expect((await automations.findOneById(scope(), routine.id)).unwrap().target).toMatchObject({
        credentialScopes: ['automations:read'],
      });
    });

    it('watches a mail account for its live routines, and fires the ones whose query matched', async () => {
      const botId = await insertBot();
      const connectionId = randomUUID();
      const mail = (query: string | null, position: number) =>
        triggerFromInput(
          { source: 'gmail', event: 'mail_received', connectionId, query, track: null },
          position,
        );
      const routine = (name: string, query: string | null) =>
        AutomationEntity.createRoutine({
          organizationId,
          ownerUserId: userId,
          botId,
          name,
          prompt: 'Answer the mail.',
          triggers: [mail(query, 0)],
          active: true,
          credentialScopes: null,
          now: new Date(),
        });
      const billing = routine('Billing mail', 'from:billing@client.test');
      const anyMail = routine('Any mail', null);
      const paused = routine('Paused', 'is:starred');
      paused.pause('user', new Date());
      for (const each of [billing, anyMail, paused]) await automations.insert(each);

      const watched = await automations.findWatchedSubjects('gmail');
      const mine = watched.filter((subject) => subject.subjectRef === connectionId);
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({ organizationId });
      expect([...mine[0].filters].sort()).toEqual(['from:billing@client.test', null].sort());

      const fire = async (externalId: string, matched: string[], inbox = true) => {
        const [row]: { id: string }[] = await dataSource.query(
          `INSERT INTO "inbound_event"
             ("organizationId", "source", "externalId", "eventType", "subjectKind", "subjectRef", "occurredAt")
           VALUES ($1, 'gmail', $2, 'mail_received', 'gmail_connection', $3, now()) RETURNING "id"`,
          [organizationId, externalId, connectionId],
        );
        return events.execute(
          new FireEventTriggersCommand({
            organizationId,
            inboundEventId: row.id,
            source: 'gmail',
            eventType: 'mail_received',
            subjectRef: connectionId,
            externalId,
            actorIsOwnApp: false,
            attributes: { query: matched, inbox },
          }),
        );
      };
      expect(await fire(`${connectionId}:m1`, [])).toBe(1);
      expect(await fire(`${connectionId}:m2`, ['from:billing@client.test'])).toBe(2);
      // Archived by a filter: the query's routine wakes, the one for any mail does not.
      expect(await fire(`${connectionId}:m3`, ['from:billing@client.test'], false)).toBe(1);
    });

    // A tracked watch woken by plain mail would tell a reminder as news; one
    // listed among the plain filters would be read twice.
    it('lists a tracked mail watch apart, and fires it only on events addressed to it', async () => {
      const botId = await insertBot();
      const connectionId = randomUUID();
      const track = { keyAfter: 'Shipment', states: ['delivered', 'shipped'], reconcileDays: 5 };
      const routine = (name: string, tracked: typeof track | null) =>
        AutomationEntity.createRoutine({
          organizationId,
          ownerUserId: userId,
          botId,
          name,
          prompt: 'Tell me about parcels.',
          triggers: [
            triggerFromInput(
              {
                source: 'gmail',
                event: 'mail_received',
                connectionId,
                query: 'from:carrier.test',
                track: tracked,
              },
              0,
            ),
          ],
          active: true,
          credentialScopes: null,
          now: new Date(),
        });
      const plain = routine('Carrier mail', null);
      const parcels = routine('Parcels', track);
      for (const each of [plain, parcels]) await automations.insert(each);
      const trackedTrigger = parcels.triggers[0].id;

      const [mine] = (await automations.findWatchedSubjects('gmail')).filter(
        (subject) => subject.subjectRef === connectionId,
      );
      expect(mine.filters).toEqual(['from:carrier.test']);
      expect(mine.tracked).toEqual([
        { triggerId: trackedTrigger, query: 'from:carrier.test', track },
      ]);

      const fire = async (externalId: string, attributes: Record<string, unknown>) => {
        const [row]: { id: string }[] = await dataSource.query(
          `INSERT INTO "inbound_event"
             ("organizationId", "source", "externalId", "eventType", "subjectKind", "subjectRef", "occurredAt")
           VALUES ($1, 'gmail', $2, 'mail_received', 'gmail_connection', $3, now()) RETURNING "id"`,
          [organizationId, externalId, connectionId],
        );
        return events.execute(
          new FireEventTriggersCommand({
            organizationId,
            inboundEventId: row.id,
            source: 'gmail',
            eventType: 'mail_received',
            subjectRef: connectionId,
            externalId,
            actorIsOwnApp: false,
            attributes: { inbox: true, ...attributes },
          }),
        );
      };
      expect(await fire(`${connectionId}:m1`, { query: ['from:carrier.test'] })).toBe(1);
      expect(
        await fire(`${connectionId}:track:${trackedTrigger}:c1`, {
          query: ['from:carrier.test'],
          forTrigger: trackedTrigger,
          catchUp: true,
        }),
      ).toBe(1);
      const runs: { automationId: AutomationId }[] = await dataSource.query(
        `SELECT "automationId" FROM automation_run WHERE "organizationId" = $1`,
        [organizationId],
      );
      expect(runs.map((run) => run.automationId).sort()).toEqual([plain.id, parcels.id].sort());
    });

    it("records the bot turn its run became, and reads the run's status from it", async () => {
      const { botId, routine } = await insertBotRoutine('Stand-up', 'Post the stand-up.', 11);
      const now = new Date();
      const run = await fireByHand(routine, now);
      const [turn]: { id: string }[] = await dataSource.query(
        `INSERT INTO bot_turn ("organizationId", "botId", "conversationId", status, origin, provider, model)
         VALUES ($1, $2, $2, 'running', 'routine', 'glm', 'glm-5.3') RETURNING id`,
        [organizationId, botId],
      );
      run.dispatched({ kind: 'bot_turn', turnId: turn.id }, routine.revision.id, now);
      await runs.save(run, 'correlation');

      const [stored] = await dataSource.query(
        `SELECT "botTurnId", "sessionId" FROM automation_run WHERE id = $1`,
        [run.id],
      );
      expect(stored).toEqual({ botTurnId: turn.id, sessionId: null });
      expect((await runs.findOne(scope(), run.id)).unwrap()).toMatchObject({
        status: 'running',
        projectId: null,
      });
      // Its routine reads as running for as long as one of its runs has not ended.
      const since = Time.now().subtract(Duration.days(1)).toDate();
      const digest = (await runs.digests(scope(), [routine.id], since)).get(routine.id);
      expect(digest).toMatchObject({ running: true, runCount: 1 });
      // The run page reads it too: no project, agent or host, which are its bot's.
      await expect(
        new FindAutomationRunQueryHandler(runs).execute(
          new FindAutomationRunQuery({ scope: scope(), runId: run.id }),
        ),
      ).resolves.toMatchObject({ status: 'running', projectId: null, agent: null, hostId: null });
    });

    // What breaks it: reading a bot run's outcome from its live turn alone.
    // Clearing the bot's chat deletes the turn and nulls `botTurnId`, and a
    // run that failed then read as running, in the routine's card and the run
    // page, for as long as the run is kept.
    it("reads a routine run's outcome from the bots' ledger once a cleared chat took its turn", async () => {
      const { botId, routine } = await insertBotRoutine('Nightly check', 'Check the build.', 3);
      const now = new Date();
      const run = await fireByHand(routine, now);
      const [turn]: { id: string }[] = await dataSource.query(
        `INSERT INTO bot_turn ("organizationId", "botId", "conversationId", status, origin, provider, model,
                               failure, "startedAt", "endedAt")
         VALUES ($1, $2, $2, 'failed', 'routine', 'glm', 'glm-5.3', 'credential', now(), now()) RETURNING id`,
        [organizationId, botId],
      );
      run.dispatched({ kind: 'bot_turn', turnId: turn.id }, routine.revision.id, now);
      await runs.save(run, 'correlation');
      // What the turn's end wrote to the ledger, keyed by the run.
      await dataSource.query(
        `INSERT INTO bot_turn_time ("turnId", "organizationId", "botId", "automationRunId", origin, status,
                                    failure, "startedAt", "endedAt", "activeMs")
         VALUES ($1, $2, $3, $4, 'routine', 'failed', 'credential', now(), now(), 1200)`,
        [turn.id, organizationId, botId, run.id],
      );

      // The chat is cleared: the turn goes, and the run keeps no link to it.
      await dataSource.query(`DELETE FROM bot_turn WHERE id = $1`, [turn.id]);
      const [stored] = await dataSource.query(
        `SELECT "botTurnId" FROM automation_run WHERE id = $1`,
        [run.id],
      );
      expect(stored.botTurnId).toBeNull();

      expect((await runs.findOne(scope(), run.id)).unwrap()).toMatchObject({ status: 'failed' });
      const digest = (
        await runs.digests(scope(), [routine.id], Time.now().subtract(Duration.days(1)).toDate())
      ).get(routine.id);
      expect(digest).toMatchObject({ running: false, runCount: 1 });
      expect(digest?.lastRuns.map((last) => last.status)).toEqual(['failed']);
    });

    // What a routine's card says of each run. What breaks it: a
    // quiet turn read as a reply, a refused notice read as sent, or a skip
    // missing from the card, so a routine that did not run looks like one that
    // ran and found nothing.
    it("reads each run's report and notice from its turn, and lists skipped runs for the Routines tab", async () => {
      const { botId, routine } = await insertBotRoutine(
        'Shipment watch',
        'Tell me when the shipment moves.',
        13,
      );
      const step = (name: string, isError: boolean) => ({
        callId: randomUUID(),
        name,
        input: {},
        output: isError ? 'refused' : 'ok',
        isError,
      });
      let minute = 0;
      const runOf = async (
        turn: {
          status: string;
          messages: { role: string; content: string; steps?: unknown[] }[];
        } | null,
      ) => {
        minute += 1;
        const at = Time.now()
          .subtract(Duration.minutes(60 - minute))
          .toDate();
        const run = await fireByHand(routine, at);
        if (!turn) {
          run.skip('workspace_rate_limited', at);
          await runs.save(run, 'correlation');
          return run.id;
        }
        const [row]: { id: string }[] = await dataSource.query(
          `INSERT INTO bot_turn ("organizationId", "botId", "conversationId", status, origin, provider, model)
           VALUES ($1, $2, $2, $3, 'routine', 'glm', 'glm-5.3') RETURNING id`,
          [organizationId, botId, turn.status],
        );
        for (const [position, message] of turn.messages.entries()) {
          await dataSource.query(
            `INSERT INTO bot_message ("organizationId", "botId", "conversationId", "turnId", role, content, steps, position)
             VALUES ($1, $2, $2, $3, $4, $5, $6::jsonb, $7)`,
            [
              organizationId,
              botId,
              row.id,
              message.role,
              message.content,
              JSON.stringify(message.steps ?? []),
              position,
            ],
          );
        }
        run.dispatched({ kind: 'bot_turn', turnId: row.id }, routine.revision.id, at);
        await runs.save(run, 'correlation');
        return run.id;
      };

      const quiet = await runOf({
        status: 'completed',
        messages: [{ role: 'activity', content: '', steps: [step('nothing_to_report', false)] }],
      });
      const notified = await runOf({
        status: 'completed',
        messages: [{ role: 'activity', content: '', steps: [step('notify', false)] }],
      });
      const refused = await runOf({
        status: 'completed',
        messages: [
          { role: 'activity', content: '', steps: [step('notify', true)] },
          { role: 'assistant', content: 'It moved to Lyon.' },
        ],
      });
      const skipped = await runOf(null);

      const read = async (statuses?: readonly AutomationRunStatus[]) =>
        (
          await runs.digests(
            scope(),
            [routine.id],
            Time.now().subtract(Duration.days(1)).toDate(),
            statuses,
          )
        )
          .get(routine.id)
          ?.lastRuns.map((run) => ({
            id: run.id,
            status: run.status,
            skipReason: run.skipReason,
            ...routineRunReportOf(run.status, run.routineTrace),
          }));

      expect(await read(AUTOMATION_RUN_STATUSES)).toEqual([
        {
          id: skipped,
          status: 'skipped',
          skipReason: 'workspace_rate_limited',
          report: null,
          notice: null,
        },
        { id: refused, status: 'completed', skipReason: null, report: 'replied', notice: 'failed' },
        { id: notified, status: 'completed', skipReason: null, report: 'quiet', notice: 'sent' },
        { id: quiet, status: 'completed', skipReason: null, report: 'quiet', notice: null },
      ]);
      // The lists that read the runs that became turns still leave the skip out.
      expect((await read())?.map((run) => run.id)).toEqual([refused, notified, quiet]);
    });
  });

  describe('where runs start', () => {
    it('stores a vendor’s automation with no host, and reads its place back', async () => {
      const automation = await createAutomation([hourly(0)], {
        where: { place: 'cursor', hostId: null, agent: 'cursor' },
      });
      const read = (await automations.findOneById(scope(), automation.id)).unwrap();
      expect(read.target).toMatchObject({
        kind: 'session',
        revision: { place: 'cursor', hostId: null, agent: 'cursor' },
      });
    });

    it('refuses a revision that runs on a host but names none', async () => {
      const automation = await createAutomation([hourly(0)]);
      await expect(
        dataSource.query(`UPDATE "automation_revision" SET "hostId" = NULL WHERE "id" = $1`, [
          automation.revision.id,
        ]),
      ).rejects.toThrow(/CHK_automation_revision_place_host/);
    });

    it('lets a host run past a live cloud run started from that host', async () => {
      await settings.upsert(organizationId, { liveRunsPerHost: 1 });
      const cloud = await createAutomation([hourly(0)], { where: { place: 'claude-cloud' } });
      await run(cloud, 0, 'dispatched', { turn: 'in_progress' });
      const onHost = await createAutomation([hourly(0)]);
      const vendor = await createAutomation([hourly(0)], {
        where: { place: 'cursor', hostId: null, agent: 'cursor' },
      });
      const claim = async (automation: AutomationEntity, host: HostId | null) => {
        await run(automation, 0, 'pending');
        const [pending]: { id: string }[] = await dataSource.query(
          `SELECT "id" FROM "automation_run" WHERE "automationId" = $1 AND "outcome" = 'pending'`,
          [automation.id],
        );
        const now = new Date();
        return runs.claimSlot({
          runId: pending.id,
          automationId: automation.id,
          revisionId: automation.revision.id,
          hostId: host,
          liveRunsPerHost: 1,
          liveSince: Time.fromDate(now).subtract(Duration.days(1)).toDate(),
          claimFloor: Time.fromDate(now).subtract(Duration.days(1)).toDate(),
          now,
        });
      };

      expect(await claim(onHost, hostId)).toBe(true);
      // With no host, only the automation's own runs are counted.
      expect(await claim(vendor, null)).toBe(true);
    });

    it('launches a host’s run again as the automation is now', async () => {
      const automation = await createAutomation([hourly(0)]);
      await run(automation, 0, 'pending');
      const [{ id }]: { id: string }[] = await dataSource.query(
        `SELECT "id" FROM "automation_run" WHERE "automationId" = $1`,
        [automation.id],
      );
      const now = new Date();
      const claim = (revisionId: string, at = now) =>
        runs.claimSlot({
          runId: id,
          automationId: automation.id,
          revisionId,
          hostId,
          liveRunsPerHost: 2,
          liveSince: Time.fromDate(now).subtract(Duration.days(1)).toDate(),
          claimFloor: Time.fromDate(at).subtract(Duration.hours(1)).toDate(),
          now: at,
        });
      expect(await claim(automation.revision.id)).toBe(true);
      automation.reviseSession({ revision: { prompt: 'Reworded.' } }, userId, now);
      expect(await automations.save(automation, automation.version)).toBe('saved');
      expect(await claim(automation.revision.id)).toBe(true);

      // Moved to a vendor, the host's session may still be starting: it waits the claim out.
      const moved = (await automations.findOneByIdForSystem(automation.id)).unwrap();
      moved.reviseSession(
        { revision: { place: 'cursor', hostId: null, agent: 'cursor' } },
        userId,
        now,
      );
      expect(await automations.save(moved, moved.version)).toBe('saved');
      expect(await claim(moved.revision.id)).toBe(false);
      expect(
        await claim(moved.revision.id, Time.fromDate(now).add(Duration.hours(2)).toDate()),
      ).toBe(true);
    });

    // What breaks this: a claim that replaces the revision another job is already launching.
    it.each([
      ['its prompt changed', () => ({ prompt: 'Something else.' })],
      [
        'it moved to a host',
        () => ({ place: 'host' as const, hostId, agent: 'claude-code' as const }),
      ],
    ])(
      'launches once when two jobs for one run claim it at the same moment, though %s',
      async (_name, change) => {
        const before = await createAutomation([hourly(0)], {
          where: { place: 'cursor', hostId: null, agent: 'cursor' },
        });
        await run(before, 0, 'pending');
        const [{ id }]: { id: string }[] = await dataSource.query(
          `SELECT "id" FROM "automation_run" WHERE "automationId" = $1`,
          [before.id],
        );
        const edited = (await automations.findOneByIdForSystem(before.id)).unwrap();
        edited.reviseSession({ revision: change() }, userId, new Date());
        expect(await automations.save(edited, edited.version)).toBe('saved');

        const execute = vi.fn(async () => {
          const sessionId = randomUUID();
          await dataSource.query(
            `INSERT INTO "work_session"
               ("id", "organizationId", "projectId", "createdByUserId", "name", "slug", "agent",
                "state", "place", "origin", "idempotencyKey")
             VALUES ($1, $2, $3, $4, 'run', $5, 'cursor', 'open', 'cloud', 'automation', $6)`,
            [
              sessionId,
              organizationId,
              projectId,
              userId,
              `run-${sessionId.slice(0, 8)}`,
              `automation-run:${id}`,
            ],
          );
          return { sessionId };
        });
        const target = new SessionRunTarget(
          runs,
          automations,
          hostVitalsFake({ lastFreeDisk: async () => null }),
          commandBusFake(execute),
        );
        const job = async (automation: AutomationEntity) => {
          const context = {
            run: (await runs.findOneForSystem(id)).unwrap(),
            automation,
            scope: emptyScope(userId, organizationId),
            limits: DEFAULT_PLATFORM_LIMITS.defaults,
            event: null,
            now: new Date(),
          };
          const decision = await target.decide(context);
          if (decision.kind === 'launch') await target.launch(context, decision.input);
          return decision;
        };

        // The run's row is held until Postgres has both claims waiting, so each
        // job has chosen its revision before either claim is written.
        const holder = dataSource.createQueryRunner();
        await holder.startTransaction();
        let jobs: ReturnType<typeof job>[] = [];
        try {
          await holder.query(`SELECT 1 FROM "automation_run" WHERE "id" = $1 FOR UPDATE`, [id]);
          jobs = [job(before), job(edited)];
          await expect.poll(() => sessionsWaitingForALock(dataSource), { timeout: 10_000 }).toBe(2);
        } finally {
          await holder.rollbackTransaction();
          await holder.release();
        }
        const decisions = await Promise.all(jobs);

        expect(decisions.map((decision) => decision.kind).sort()).toEqual(['defer', 'launch']);
        expect(execute).toHaveBeenCalledTimes(1);
        const launched = decisions.find((decision) => decision.kind === 'launch');
        const [{ revisionId }]: { revisionId: string }[] = await dataSource.query(
          `SELECT "revisionId" FROM "automation_run" WHERE "id" = $1`,
          [id],
        );
        expect(launched).toMatchObject({ revisionId });
      },
    );

    it('keeps what one job settled when another, slower one puts the run off', async () => {
      const automation = await createAutomation([hourly(0)]);
      await run(automation, 0, 'pending');
      const [{ id }]: { id: string }[] = await dataSource.query(
        `SELECT "id" FROM "automation_run" WHERE "automationId" = $1`,
        [automation.id],
      );
      const [winner, late, launched] = [
        (await runs.findOneForSystem(id)).unwrap(),
        (await runs.findOneForSystem(id)).unwrap(),
        (await runs.findOneForSystem(id)).unwrap(),
      ];
      winner.skip('paused', new Date());
      await runs.save(winner, 'correlation');
      late.defer(new Date(), new Date());
      await runs.save(late, 'correlation');

      expect((await runs.findOneForSystem(id)).unwrap()).toMatchObject({
        outcome: 'skipped',
        skipReason: 'paused',
      });

      // A session that started all the same is not lost to the skip.
      const other = await createAutomation([hourly(0)]);
      await run(other, 0, 'dispatched');
      const [[{ sessionId }]]: [{ sessionId: SessionId }[]] = await dataSource.query(
        `DELETE FROM "automation_run" WHERE "automationId" = $1 RETURNING "sessionId"`,
        [other.id],
      );
      launched.dispatched({ kind: 'session', sessionId }, automation.revision.id, new Date());
      await runs.save(launched, 'correlation');
      late.skip('paused', new Date());
      await runs.save(late, 'correlation');
      expect((await runs.findOneForSystem(id)).unwrap()).toMatchObject({
        outcome: 'dispatched',
        sessionId,
      });
    });

    it.each([
      ['its prompt changed', () => ({ prompt: 'Something else.' })],
      [
        'its repository changed',
        () => ({
          repositories: [
            { installationId: randomUUID(), githubRepoId: '202', fullName: 'acme/other' },
          ],
        }),
      ],
      [
        'it moved to a host',
        () => ({ place: 'host' as const, hostId, agent: 'claude-code' as const }),
      ],
    ])(
      'launches a vendor’s run again as it was first asked for, though %s',
      async (_name, change) => {
        const automation = await createAutomation([hourly(0)], {
          where: { place: 'cursor', hostId: null, agent: 'cursor' },
        });
        await run(automation, 0, 'pending');
        const [{ id }]: { id: string }[] = await dataSource.query(
          `SELECT "id" FROM "automation_run" WHERE "automationId" = $1`,
          [automation.id],
        );
        const execute = vi.fn().mockRejectedValue(new Error('the answer was lost'));
        const target = new SessionRunTarget(
          runs,
          automations,
          hostVitalsFake({ lastFreeDisk: async () => null }),
          commandBusFake(execute),
        );
        const attempt = async () => {
          const context = {
            run: (await runs.findOneForSystem(id)).unwrap(),
            automation: (await automations.findOneByIdForSystem(automation.id)).unwrap(),
            scope: emptyScope(userId, organizationId),
            limits: DEFAULT_PLATFORM_LIMITS.defaults,
            event: null,
            now: new Date(),
          };
          const decision = await target.decide(context);
          if (decision.kind !== 'launch')
            throw new Error(`the run was not launched: ${decision.kind}`);
          await expect(target.launch(context, decision.input)).rejects.toThrow('lost');
          return decision;
        };

        const loadedBefore = (await runs.findOneForSystem(id)).unwrap();
        // The run fired at one revision and is first launched at the next.
        automation.reviseSession({ revision: { prompt: 'Second wording.' } }, userId, new Date());
        expect(await automations.save(automation, automation.version)).toBe('saved');
        const first = await attempt();
        const edited = (await automations.findOneByIdForSystem(automation.id)).unwrap();
        edited.reviseSession({ revision: change() }, userId, new Date());
        expect(await automations.save(edited, edited.version)).toBe('saved');

        // A second job for the run, which weighed it before the first claimed it.
        const now = new Date();
        const late = await runs.claimSlot({
          runId: id,
          automationId: automation.id,
          revisionId: edited.revision.id,
          hostId: edited.revision.kind === 'session' ? edited.revision.hostId : null,
          liveRunsPerHost: 2,
          liveSince: Time.fromDate(now).subtract(Duration.days(1)).toDate(),
          claimFloor: Time.fromDate(now).subtract(Duration.hours(1)).toDate(),
          now,
        });
        expect(late).toBe(false);
        await expect(attempt()).resolves.toEqual(first);
        // Another job, which read the run before it was claimed, puts it off.
        loadedBefore.defer(new Date(), now);
        await runs.save(loadedBefore, 'correlation');
        await expect(attempt()).resolves.toEqual(first);
        expect(first.revisionId).toBe(automation.revision.id);
        expect(first.input).toMatchObject({ kind: 'vendor' });
        // The next run is the edited automation's.
        const current = (await automations.findOneByIdForSystem(automation.id)).unwrap();
        expect(current.revision.id).toBe(edited.revision.id);
      },
    );
  });

  describe('project archive', () => {
    it("finds only the workspace's automations in that project", async () => {
      const automation = await createAutomation([hourly(0)]);
      const found = await automations.findLiveInProjectForSystem(organizationId, projectId);
      expect(found.map((candidate) => candidate.id)).toEqual([automation.id]);
      expect(await automations.findLiveInProjectForSystem(otherOrganizationId, projectId)).toEqual(
        [],
      );
    });
  });
});
