import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { OutboxService, sqlList } from '@oppenheimer/backend-ddd';
import {
  type AutomationId,
  type BotId,
  type HostId,
  type OrganizationId,
  QUEUE_NAMES,
  type SessionId,
} from '@oppenheimer/shared';
import {
  AUTOMATION_PLACES,
  type AutomationRunStatus,
  type AutomationSkipReason,
  isVendorPlace,
  LISTED_RUN_STATUSES,
  UNFINISHED_RUN_STATUSES,
} from '@oppenheimer/shared/automations';
import { None, type Option, Some } from 'oxide.ts';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { RUNNING_SESSION_STATES } from '../../sessions/domain/session-state.policy';
import {
  LIVE_TURN_STATES,
  STARTED_TURN_STATES,
} from '../../sessions/domain/transcript/session-turn.policy';
import { AutomationResource } from '../automations.resource';
import type {
  AutomationRunDigest,
  RunHistoryBucket,
  RunPage,
  RunReadModel,
} from '../domain/automation-read.types';
import { FAILED_RUN_STATUS } from '../domain/automation-status.policy';
import {
  type AutomationRunEntity,
  COUNTED_RUN_OUTCOMES,
  outcomesGivingWayTo,
} from '../domain/runs/automation-run.entity';
import { AutomationRunMapper, type RunReadRow } from './automation-run.mapper';
import { AutomationRunOrmEntity } from './automation-run.orm-entity';
import type {
  AutomationRunDayCount,
  AutomationRunRepositoryPort,
  LiveRun,
  RunDayRange,
  RunFilters,
  StartedSession,
} from './automation-run.repository.port';

/** The job name the runs worker dispatches a pending run under. */
export const DISPATCH_RUN_JOB = 'dispatch';

const VENDOR_PLACES = AUTOMATION_PLACES.filter(isVendorPlace);

/**
 * A dispatched run is live while its session's first turn has not ended —
 * the agent is still on the task it was given — or, before that turn is
 * folded, while the session has not started or failed. A session left open
 * after its agent finished is not a live run: it holds no place on the host.
 */
const LIVE_JOINS = `
  LEFT JOIN "work_session" ws ON ws."id" = run."sessionId"
  LEFT JOIN "session_turn" turn ON turn."sessionId" = run."sessionId" AND turn."seq" = 1`;
/**
 * A run is live while its session is.
 *
 * `ws."stoppedAt"` is the half that is easy to miss: stopping a session ends
 * its processes and leaves the worktree, so the lifecycle deliberately does
 * *not* move — a stopped session is still `open`, with `stoppedAt` set, and
 * can be restarted (`session-state.policy`). Counted as live, every stopped
 * session held one of its host's slots for ever: measured, six of them on one
 * host filled a `liveRunsPerHost` of two, and every automation pointed at that
 * host stopped dispatching, deferring for ever behind panes that had not
 * existed for hours.
 */
const LIVE_WHERE = `(ws."stoppedAt" IS NULL AND (turn."state" IN (${sqlList(LIVE_TURN_STATES)})
  OR (turn."state" IS NULL AND ws."state" IN (${sqlList(RUNNING_SESSION_STATES)}))))`;

/**
 * A run's status, derived once, here: the firing's own outcome until it
 * is dispatched, then the session's first turn — and, for a session whose turn
 * has not been folded yet, the session's lifecycle. A bot routine's run is its
 * bot turn's status, which names the same five states: once the turn ended,
 * as the bots' ledger kept it (`bot_turn_time`), since clearing the bot's chat
 * deletes the turn and nulls `botTurnId`, which would read as running; while
 * it is queued or running, the live turn's.
 */
const STATUS_SQL = `
  CASE
    WHEN run."outcome" = 'pending' THEN 'queued'
    WHEN run."outcome" = 'skipped' THEN 'skipped'
    WHEN run."outcome" = 'expired' THEN 'expired'
    WHEN btt."status" IS NOT NULL THEN btt."status"
    WHEN run."botTurnId" IS NOT NULL THEN bt."status"
    WHEN turn."state" IS NULL THEN
      CASE ws."state" WHEN 'failed' THEN 'failed' WHEN 'resolved' THEN 'completed' ELSE 'running' END
    WHEN turn."state" = 'queued' THEN 'queued'
    WHEN turn."state" IN (${sqlList(STARTED_TURN_STATES)}) THEN 'running'
    ELSE turn."state"
  END`;

/** A row of the runs' counts by day: its ids, and the rest as the driver sent it. */
interface RunDayCountRow extends Record<string, unknown> {
  automationId: AutomationId;
  botId: BotId | null;
}

/** The rows `STATUS_SQL` reads a run's status from, joined onto `run`. */
const STATUS_JOINS = `
  LEFT JOIN "work_session" ws ON ws."id" = run."sessionId"
  LEFT JOIN "session_turn" turn ON turn."sessionId" = run."sessionId" AND turn."seq" = 1
  LEFT JOIN "bot_turn" bt ON bt."id" = run."botTurnId"
  LEFT JOIN LATERAL (
    SELECT t."status" FROM "bot_turn_time" t
     WHERE t."organizationId" = run."organizationId" AND t."automationRunId" = run."id"
     ORDER BY t."endedAt" DESC LIMIT 1
  ) btt ON true`;

/**
 * What a routine run's bot turn kept, for its report (`routine-run-report.policy`):
 * whether it left words, and whether a `notify` call was stored or refused. It
 * reads only the turn's own messages (`IDX_bot_message_turn`) and the name and
 * error flag of each call, never what was written. Null for a session's run.
 * It reads every call's stored output, so it is joined only onto rows already
 * cut to what is shown (`digests`' last six), never onto a whole window.
 */
const ROUTINE_TRACE_JOIN = `
  LEFT JOIN "bot_turn" bt ON bt."id" = ranked."botTurnId"
  LEFT JOIN LATERAL (
    SELECT
      COALESCE(bool_or(m."role" = 'assistant' AND m."content" <> ''), false) AS "said",
      COALESCE(bool_or(s.step->>'name' = 'notify' AND s.step->>'isError' = 'false'
        AND s.step->>'output' IS NOT NULL), false) AS "noticeSent",
      COALESCE(bool_or(s.step->>'name' = 'notify' AND s.step->>'isError' = 'true'), false) AS "noticeFailed"
    FROM "bot_message" m
    LEFT JOIN LATERAL jsonb_array_elements(
      CASE WHEN m."role" = 'activity' AND jsonb_typeof(m."steps") = 'array' THEN m."steps" ELSE '[]'::jsonb END
    ) AS s(step) ON true
    WHERE m."organizationId" = bt."organizationId" AND m."turnId" = bt."id"
  ) trace ON bt."id" IS NOT NULL`;

/**
 * The read model's one select. It names three tables of the sessions module —
 * `work_session`, `session_turn`, `session_checkout` — which the composite
 * foreign key from `automation_run` already does: execution lives there, and a
 * run list that could not filter by it would have to page in memory. It only
 * ever reads them.
 */
const READ_MODEL_SQL = `
  SELECT
    run."id", run."automationId", run."cause", run."causeSummary", run."outcome",
    run."skipReason", run."sessionId", run."createdAt", run."scheduledFor", run."dispatchedAt",
    a."name" AS "automationName", a."deletedAt" AS "automationDeletedAt", a."projectId",
    rev."number" AS "revisionNumber", rev."agent", rev."model", rev."hostId",
    ws."name" AS "sessionName", ws."nameSource" AS "sessionNameSource",
    (SELECT c."branch" FROM "session_checkout" c
      WHERE c."sessionId" = run."sessionId" ORDER BY c."createdAt" LIMIT 1) AS "branch",
    turn."state" AS "turnState", turn."startedAt" AS "turnStartedAt", turn."endedAt" AS "turnEndedAt",
    turn."exitCode" AS "turnExitCode", turn."result" AS "turnResult",
    turn."failureDetail" AS "turnFailureDetail", turn."costUsd" AS "turnCostUsd",
    turn."permissionDenials" AS "turnPermissionDenials", turn."prompt" AS "turnPrompt",
    run."botTurnId", ${STATUS_SQL} AS "status"
  FROM "automation_run" run
  JOIN "automation" a ON a."id" = run."automationId"
  JOIN "automation_revision" rev ON rev."id" = run."revisionId"
  ${STATUS_JOINS}`;

/** Insert a firing and, when it is pending, stage its dispatch — inside the caller's transaction. */
export async function insertRunWithin(
  manager: EntityManager,
  outbox: OutboxService,
  mapper: AutomationRunMapper,
  run: AutomationRunEntity,
  correlationId: string | null,
): Promise<boolean> {
  const record = mapper.toRecord(run);
  const inserted: { id: string }[] = await manager.query(
    `INSERT INTO "automation_run"
       ("id", "organizationId", "automationId", "revisionId", "triggerId", "cause", "causeKey",
        "causeSummary", "inboundEventId", "scheduledFor", "outcome", "skipReason",
        "availableAt", "attempts", "requestedByUserId", "webhookPayload", "createdAt", "updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     ON CONFLICT ("automationId", "causeKey") DO NOTHING
     RETURNING "id"`,
    [
      record.id,
      record.organizationId,
      record.automationId,
      record.revisionId,
      record.triggerId,
      record.cause,
      record.causeKey,
      record.causeSummary,
      record.inboundEventId,
      record.scheduledFor,
      record.outcome,
      record.skipReason,
      record.availableAt,
      record.attempts,
      record.requestedByUserId,
      record.webhookPayload,
      record.createdAt,
      record.updatedAt,
    ],
  );
  if (inserted.length === 0) return false;
  if (run.isPending) await stageDispatch(manager, outbox, run, correlationId);
  await outbox.stageEvents(manager, run.domainEvents);
  run.clearEvents();
  return true;
}

async function stageDispatch(
  manager: EntityManager,
  outbox: OutboxService,
  run: AutomationRunEntity,
  correlationId: string | null,
): Promise<void> {
  await outbox.stageJob(manager, {
    queue: QUEUE_NAMES.AUTOMATION_RUNS,
    jobName: DISPATCH_RUN_JOB,
    payload: { runId: run.id },
    reason: `automation ${run.automationId} fired (${run.cause}) and its run owes a dispatch`,
    aggregateId: run.id,
    availableAt: run.availableAt,
    correlationId,
  });
}

/**
 * Take the firing lock of each workspace, for the rest of the caller's
 * transaction: every path that weighs a firing against the hourly caps — the
 * scheduler's tick, an event — counts and inserts under it, so two of them
 * cannot both read the same count and both take the last slot. One
 * transaction-scoped advisory lock per workspace, taken in one fixed order so
 * a tick holding several never deadlocks with another; the key is namespaced
 * so it cannot meet another module's advisory lock by accident.
 */
export async function lockWorkspaceFiring(
  manager: EntityManager,
  organizationIds: readonly OrganizationId[],
): Promise<void> {
  if (organizationIds.length === 0) return;
  await manager.query(
    `SELECT pg_advisory_xact_lock(hashtext('automation-firing:' || ordered."id"))
       FROM (SELECT DISTINCT "id" FROM unnest($1::text[]) AS "id" ORDER BY "id") ordered`,
    [[...organizationIds]],
  );
}

/**
 * Take the dispatch locks of an automation and of the host its run would start
 * on, for the rest of the caller's transaction.
 *
 * The firing lock above keeps two firings from taking the same hourly slot.
 * This is its counterpart one step later: the overlap and capacity guards
 * count what is live, and without a lock every dispatch the queue runs at once
 * reads the same count and every one of them passes. Measured, a cap of one
 * live run per automation let four through — the processor's concurrency,
 * exactly.
 *
 * The host's is for `liveRunsPerHost`, which is the machine's. The
 * automation's own is for overlap, which the host's cannot hold alone: an
 * automation moved between two of its runs starts them in different places, and
 * one in the cloud has no host. The automation's is always taken first, so two
 * dispatches never wait for each other. Same namespaced, transaction scoped
 * advisory lock, for the same reasons written above it.
 */
async function lockDispatch(
  manager: EntityManager,
  automationId: AutomationId,
  hostId: HostId | null,
): Promise<void> {
  await takeDispatchLock(manager, `automation:${automationId}`);
  if (hostId) await takeDispatchLock(manager, hostId);
}

async function takeDispatchLock(manager: EntityManager, subject: string): Promise<void> {
  await manager.query(
    `SELECT pg_advisory_xact_lock(hashtext('automation-dispatch:' || $1::text))`,
    [subject],
  );
}

/** The last hour's counted firings, for the rate guards — inside the caller's transaction. */
export async function countRecentWithin(
  manager: EntityManager,
  organizationId: OrganizationId,
  automationId: AutomationId,
  since: Date,
): Promise<{ automation: number; workspace: number }> {
  const [row]: { automation: string; workspace: string }[] = await manager.query(
    `SELECT count(*) FILTER (WHERE "automationId" = $2) AS "automation", count(*) AS "workspace"
       FROM "automation_run"
      WHERE "organizationId" = $1 AND "createdAt" >= $3 AND "outcome" IN (${sqlList(COUNTED_RUN_OUTCOMES)})`,
    [organizationId, automationId, since],
  );
  return { automation: Number(row.automation), workspace: Number(row.workspace) };
}

/**
 * The last hour's counted firings of several workspaces in one statement, per
 * automation and per workspace (IDX_automation_run_organization_created).
 */
export async function countRecentByWorkspaceWithin(
  manager: EntityManager,
  organizationIds: readonly OrganizationId[],
  since: Date,
): Promise<{ byAutomation: Map<string, number>; byWorkspace: Map<string, number> }> {
  const byAutomation = new Map<string, number>();
  const byWorkspace = new Map<string, number>();
  if (organizationIds.length === 0) return { byAutomation, byWorkspace };
  const rows: {
    organizationId: OrganizationId;
    automationId: AutomationId | null;
    count: string;
  }[] = await manager.query(
    `SELECT "organizationId",
              CASE WHEN GROUPING("automationId") = 0 THEN "automationId" END AS "automationId",
              count(*) AS "count"
         FROM "automation_run"
        WHERE "organizationId" = ANY($1::uuid[]) AND "createdAt" >= $2
          AND "outcome" IN (${sqlList(COUNTED_RUN_OUTCOMES)})
        GROUP BY GROUPING SETS (("organizationId", "automationId"), ("organizationId"))`,
    [[...organizationIds], since],
  );
  for (const row of rows) {
    if (row.automationId === null) byWorkspace.set(row.organizationId, Number(row.count));
    else byAutomation.set(row.automationId, Number(row.count));
  }
  return { byAutomation, byWorkspace };
}

/**
 * The runs list's tenant clause, on `run."organizationId"` itself, so the
 * planner bounds it by the window on IDX_automation_run_organization_created
 * instead of semi-joining every run the workspace kept. It restates what
 * `applyAccessScope` (packages/backend/authz/src/scope/apply-access-scope.ts)
 * does for an organization-only resource — a bypass with no organization
 * reaches every workspace (audited upstream), any other scope with no
 * organization reaches nothing — and is
 * right only while `AutomationResource.scopes` is `['organization']`; a test
 * pins that. `null` is no clause at all.
 */
export function runTenantPredicate(
  scope: AccessScope,
  parameterIndex: number,
): { clause: string; values: unknown[] } | null {
  if (!scope.organizationId) return scope.bypass ? null : { clause: 'FALSE', values: [] };
  return { clause: `run."organizationId" = $${parameterIndex}`, values: [scope.organizationId] };
}

@Injectable()
export class AutomationRunRepository
  extends ScopedRepositoryBase<AutomationRunOrmEntity>
  implements AutomationRunRepositoryPort
{
  protected readonly resource = AutomationResource;
  protected readonly alias = 'run';

  constructor(
    @InjectRepository(AutomationRunOrmEntity)
    protected readonly repository: Repository<AutomationRunOrmEntity>,
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly mapper: AutomationRunMapper,
  ) {
    super();
  }

  async insertFiring(
    run: AutomationRunEntity,
    correlationId: string,
  ): Promise<{ runId: string; inserted: boolean }> {
    const inserted = await this.outbox.transaction((manager) =>
      insertRunWithin(manager, this.outbox, this.mapper, run, correlationId),
    );
    if (inserted) return { runId: run.id, inserted };
    const existing: { id: string }[] = await this.dataSource.query(
      `SELECT "id" FROM "automation_run" WHERE "automationId" = $1 AND "causeKey" = $2`,
      [run.automationId, run.causeKey],
    );
    return { runId: existing[0]?.id ?? run.id, inserted };
  }

  /**
   * Why an advisory lock, and not `SERIALIZABLE` or a counter row: serializable
   * would turn the race into retry storms on a busy workspace and every firing
   * path would need retry handling; a counter row per workspace-hour is a hot
   * row and a second truth. The lock is held for one count and one insert,
   * transaction-scoped, so it needs no cleanup.
   */
  async fireUnderCaps(
    organizationId: OrganizationId,
    automationId: AutomationId,
    since: Date,
    decide: (recent: { automation: number; workspace: number }) => AutomationRunEntity,
    correlationId: string,
  ): Promise<{ run: AutomationRunEntity; runId: string; inserted: boolean }> {
    const { run, inserted } = await this.outbox.transaction(async (manager) => {
      await lockWorkspaceFiring(manager, [organizationId]);
      const decided = decide(await countRecentWithin(manager, organizationId, automationId, since));
      return {
        run: decided,
        inserted: await insertRunWithin(manager, this.outbox, this.mapper, decided, correlationId),
      };
    });
    if (inserted) return { run, runId: run.id, inserted };
    return { run, runId: await this.firingOfCause(run), inserted };
  }

  /** The run a duplicate cause already made, so a retried request reads the same run. */
  private async firingOfCause(run: AutomationRunEntity): Promise<string> {
    const existing: { id: string }[] = await this.dataSource.query(
      `SELECT "id" FROM "automation_run" WHERE "automationId" = $1 AND "causeKey" = $2`,
      [run.automationId, run.causeKey],
    );
    return existing[0]?.id ?? run.id;
  }

  async restageStalled({
    staleBefore,
    now,
    batch,
  }: Parameters<AutomationRunRepositoryPort['restageStalled']>[0]): Promise<number> {
    return this.outbox.transaction(async (manager) => {
      // IDX_automation_run_pending; SKIP LOCKED so replicas sweep disjoint rows.
      // Destructured: TypeORM answers an UPDATE with `[rows, affected]`, not the
      // rows (`PostgresQueryRunner.query`); the restage-stalled spec guards it.
      const [due]: [{ id: string; automationId: AutomationId; cause: string }[], number] =
        await manager.query(
          `UPDATE "automation_run" r SET "availableAt" = $3, "updatedAt" = $3
           FROM (SELECT "id" FROM "automation_run"
                  WHERE "outcome" = 'pending' AND "availableAt" < $1
                  ORDER BY "availableAt" LIMIT $2 FOR UPDATE SKIP LOCKED) due
          WHERE r."id" = due."id"
          RETURNING r."id", r."automationId", r."cause"`,
          [staleBefore, batch, now],
        );
      await this.outbox.stageJobs(
        manager,
        due.map((row) => ({
          queue: QUEUE_NAMES.AUTOMATION_RUNS,
          jobName: DISPATCH_RUN_JOB,
          payload: { runId: row.id },
          reason: `automation ${row.automationId}'s ${row.cause} run was still pending at the sweep`,
          aggregateId: row.id,
          // A sweep: no request owes this job, so it carries no correlation.
          correlationId: null,
        })),
      );
      return due.length;
    });
  }

  async findOneForSystem(id: string): Promise<Option<AutomationRunEntity>> {
    const record = await this.repository.findOneBy({ id });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findOneBySessionForSystem(sessionId: SessionId): Promise<Option<AutomationRunEntity>> {
    const record = await this.repository.findOneBy({ sessionId });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findStartedSessionForSystem(
    runId: string,
    idempotencyKey: string,
  ): Promise<Option<StartedSession>> {
    // UQ_work_session_organization_idempotency. The revision is read with the
    // session, not off a copy of the run another job may have claimed since.
    const [started]: StartedSession[] = await this.dataSource.query(
      `SELECT ws."id" AS "sessionId", run."revisionId"
         FROM "automation_run" run
         JOIN "automation" a ON a."id" = run."automationId"
         JOIN "work_session" ws ON ws."organizationId" = run."organizationId"
          AND ws."idempotencyKey" = $2 AND ws."origin" = 'automation'
          AND ws."createdByUserId" = a."ownerUserId"
        WHERE run."id" = $1`,
      [runId, idempotencyKey],
    );
    return started ? Some(started) : None;
  }

  async findClaimedAtForSystem(runId: string): Promise<Option<Date>> {
    const [claimed]: { claimedAt: Date }[] = await this.dataSource.query(
      `SELECT "claimedAt" FROM "automation_run"
        WHERE "id" = $1 AND "outcome" = 'pending' AND "claimedAt" IS NOT NULL`,
      [runId],
    );
    return claimed ? Some(claimed.claimedAt) : None;
  }

  async save(run: AutomationRunEntity, correlationId: string): Promise<void> {
    const record = this.mapper.toRecord(run);
    await this.outbox.transaction(async (manager) => {
      const [, affected]: [unknown[], number] = await manager.query(
        `UPDATE "automation_run"
            SET "outcome" = $2, "skipReason" = $3, "availableAt" = $4, "attempts" = $5,
                "sessionId" = $6, "dispatchedAt" = $7, "revisionId" = COALESCE($8, "revisionId"), "botTurnId" = $9,
                "updatedAt" = $11
          WHERE "id" = $1 AND "outcome" = ANY($10)`,
        [
          record.id,
          record.outcome,
          record.skipReason,
          record.availableAt,
          record.attempts,
          record.sessionId,
          record.dispatchedAt,
          // Until it is launched, the revision is the slot claim's to write.
          record.outcome === 'dispatched' ? record.revisionId : null,
          record.botTurnId,
          outcomesGivingWayTo(run.outcome),
          record.updatedAt,
        ],
      );
      if (affected === 0) return;
      // A deferral owes another look later; the delay rides the outbox row.
      if (run.isPending) await stageDispatch(manager, this.outbox, run, correlationId);
      await this.outbox.stageEvents(manager, run.domainEvents);
    });
    run.clearEvents();
  }

  async countLiveForAutomation(
    automationId: AutomationId,
    excludingRunId: string,
    since: Date,
  ): Promise<number> {
    return this.countLive(`run."automationId" = $1`, [automationId, excludingRunId, since]);
  }

  async countLiveOnHost(hostId: HostId, excludingRunId: string, since: Date): Promise<number> {
    // A cloud session holds no place on the host that started it.
    return this.countLive(`rev."hostId" = $1 AND rev."place" = 'host'`, [
      hostId,
      excludingRunId,
      since,
    ]);
  }

  async findLiveDispatchedBefore(before: Date, notBefore: Date, batch: number): Promise<LiveRun[]> {
    const rows: {
      id: string;
      organizationId: OrganizationId;
      automationId: AutomationId;
      sessionId: SessionId;
      dispatchedAt: Date;
    }[] = await this.dataSource.query(
      `SELECT run."id", run."organizationId", run."automationId", run."sessionId", run."dispatchedAt"
         FROM "automation_run" run
         ${LIVE_JOINS}
        WHERE run."outcome" = 'dispatched' AND run."dispatchedAt" < $1
          AND run."dispatchedAt" >= $2 AND ${LIVE_WHERE}
        ORDER BY run."dispatchedAt" LIMIT $3`,
      [before, notBefore, batch],
    );
    return rows.map((row) => ({
      runId: row.id,
      organizationId: row.organizationId,
      automationId: row.automationId,
      sessionId: row.sessionId,
      dispatchedAt: new Date(row.dispatchedAt),
    }));
  }

  /**
   * Reserve the run's slot on its host, or answer that there is none.
   *
   * `decide` weighed the overlap and capacity guards a moment ago, against
   * counts that anything could act on before this run did — and the queue runs
   * four dispatches at once, so all four read the same counts and all four
   * passed. Ten manual runs of an automation capped at one live run started
   * four sessions; the number was the worker count.
   *
   * So the counts are read again here, under the automation's lock and its
   * host's, and the run writes `claimedAt` before its session exists. A claim
   * counts towards both guards from that moment, so whoever loses the race sees
   * the winner. The run stays `pending`: the reservation is not a state, so every client's view of
   * the run — and "dispatched implies a session" — is untouched.
   *
   * `claimFloor` is how fresh a claim has to be to count, which is what makes a
   * process dying between the claim and the session self-correcting.
   *
   * Another run of the automation, live or claimed, refuses the slot whichever
   * overlap policy it has: both keep two from running at once, and differ only
   * in what `overlapGuard` then does with the one refused.
   *
   * Nothing here leaves the process, so the locks are held for one count and
   * one update.
   */
  async claimSlot(params: {
    revisionId: string;
    runId: string;
    automationId: AutomationId;
    hostId: HostId | null;
    liveRunsPerHost: number;
    liveSince: Date;
    claimFloor: Date;
    now: Date;
  }): Promise<boolean> {
    return this.outbox.transaction(async (manager) => {
      await lockDispatch(manager, params.automationId, params.hostId);
      // Each arm names its outcome, which is what lets Postgres answer it from
      // IDX_automation_run_dispatched and IDX_automation_run_claimed instead of
      // reading every run ever kept, under the automation's lock and its host's. A run is dispatched
      // after its claim, so one a fresh claim admits was dispatched since the
      // earlier of the two floors; the two floors themselves still decide.
      const countable = `(${LIVE_WHERE} OR (run."outcome" = 'pending' AND run."claimedAt" >= $5))`;
      const [counts]: { automation: string; host: string }[] = await manager.query(
        `SELECT
           count(*) FILTER (WHERE run."automationId" = $1) AS "automation",
           count(*) FILTER (WHERE rev."hostId" = $2 AND rev."place" = 'host') AS "host"
           FROM "automation_run" run
           JOIN "automation_revision" rev ON rev."id" = run."revisionId"
           ${LIVE_JOINS}
          WHERE run."id" <> $3
            AND ((run."outcome" = 'dispatched'
                  AND run."dispatchedAt" >= LEAST($4::timestamptz, $5::timestamptz))
              OR (run."outcome" = 'pending' AND run."claimedAt" >= $5))
            AND (run."dispatchedAt" >= $4 OR run."claimedAt" >= $5)
            AND ${countable}`,
        [params.automationId, params.hostId, params.runId, params.liveSince, params.claimFloor],
      );
      if (Number(counts.automation) > 0) return false;
      if (Number(counts.host) >= params.liveRunsPerHost) return false;

      // Two jobs for one run can both have read it before either claimed it. A
      // vendor's revision is kept from the first claim on, since its agent may be
      // running, and a host's from a vendor while its claim is fresh, since its
      // session may be starting. The job that lost comes back.
      const [, affected]: [unknown[], number] = await manager.query(
        `UPDATE "automation_run" SET "claimedAt" = $2, "revisionId" = $3, "updatedAt" = $2
          WHERE "id" = $1 AND "outcome" = 'pending'
            AND ("claimedAt" IS NULL OR "revisionId" = $3
              OR NOT EXISTS (SELECT 1 FROM "automation_revision" kept
                              WHERE kept."place" = ANY($4)
                                AND (kept."id" = "automation_run"."revisionId"
                                  OR (kept."id" = $3 AND "claimedAt" >= $5))))`,
        [params.runId, params.now, params.revisionId, VENDOR_PLACES, params.claimFloor],
      );
      return affected > 0;
    });
  }

  private async countLive(where: string, parameters: unknown[]): Promise<number> {
    const [row]: { count: string }[] = await this.dataSource.query(
      `SELECT count(*) AS "count"
         FROM "automation_run" run
         JOIN "automation_revision" rev ON rev."id" = run."revisionId"
         ${LIVE_JOINS}
        WHERE ${where} AND run."id" <> $2 AND run."outcome" = 'dispatched'
          AND run."dispatchedAt" >= $3 AND ${LIVE_WHERE}`,
      parameters,
    );
    return Number(row.count);
  }

  /**
   * The runs the caller can reach under the facets, as a CTE both the page and
   * the counts read. The tenant clause and the window sit on the run itself,
   * so the scan starts at the window, not at the workspace's first run.
   */
  private scopedRuns(
    scope: AccessScope,
    filters: Omit<RunFilters, 'statuses'>,
    of: 'sessions' | 'any' = 'sessions',
  ) {
    const values: unknown[] = [filters.since];
    const where = [`run."createdAt" >= $1`];
    if (filters.until) {
      values.push(filters.until);
      where.push(`run."createdAt" < $${values.length}`);
    }
    const tenant = runTenantPredicate(scope, values.length + 1);
    if (tenant) {
      values.push(...tenant.values);
      where.push(tenant.clause);
    }
    if (filters.automationId) {
      values.push(filters.automationId);
      where.push(`run."automationId" = $${values.length}`);
    }
    if (filters.projectId) {
      values.push(filters.projectId);
      where.push(`a."projectId" = $${values.length}`);
    }
    // The console's run lists are session automations'; a routine's runs are
    // read through its bot, by id (`digests`).
    if (of === 'sessions') where.push(`a."runTarget" = 'session'`);
    return { cte: `WITH runs AS (${READ_MODEL_SQL} WHERE ${where.join(' AND ')})`, values };
  }

  /**
   * One page of the window, and its counts: two statements, the second
   * grouping every status once so the total (the requested statuses) and the
   * tabs' counts (the listed ones) both come from it. Offset pagination,
   * because the contract promises page numbers and a total; over one
   * workspace's window (90 days at most) the offset is cheap. Keyset is the
   * next step if the window ever grows.
   */
  async page(
    scope: AccessScope,
    filters: RunFilters,
    page: number,
    limit: number,
  ): Promise<RunPage> {
    const { cte, values } = this.scopedRuns(scope, filters);
    const statuses = [...(filters.statuses ?? LISTED_RUN_STATUSES)];
    const [rows, grouped]: [RunReadRow[], { status: string; count: string }[]] = await Promise.all([
      this.dataSource.query(
        `${cte} SELECT * FROM runs WHERE "status" = ANY($${values.length + 1})
        ORDER BY "createdAt" DESC, "id" DESC
        LIMIT $${values.length + 2} OFFSET $${values.length + 3}`,
        [...values, statuses, limit, (page - 1) * limit],
      ),
      this.dataSource.query(
        `${cte} SELECT "status", count(*) AS "count" FROM runs GROUP BY "status"`,
        values,
      ),
    ]);
    const counted = new Map(grouped.map((row) => [row.status, Number(row.count)]));
    const sum = (of: readonly string[]) =>
      of.reduce((total, status) => total + (counted.get(status) ?? 0), 0);
    return {
      items: rows.map((row) => this.mapper.readModelOf(row)),
      total: sum([...new Set(statuses)]),
      counts: {
        all: sum(LISTED_RUN_STATUSES),
        completed: counted.get('completed') ?? 0,
        failed: counted.get('failed') ?? 0,
        running: sum(UNFINISHED_RUN_STATUSES),
      },
    };
  }

  async history(
    scope: AccessScope,
    filters: Omit<RunFilters, 'statuses'>,
    timezone: string,
  ): Promise<RunHistoryBucket[]> {
    const { cte, values } = this.scopedRuns(scope, filters);
    const rows: { date: string; succeeded: string; failed: string }[] = await this.dataSource.query(
      `${cte}
       SELECT to_char(("createdAt" AT TIME ZONE $${values.length + 1})::date, 'YYYY-MM-DD') AS "date",
              count(*) FILTER (WHERE "status" <> $${values.length + 3}) AS "succeeded",
              count(*) FILTER (WHERE "status" = $${values.length + 3}) AS "failed"
         FROM runs WHERE "status" = ANY($${values.length + 2})
        GROUP BY 1 ORDER BY 1`,
      [...values, timezone, [...LISTED_RUN_STATUSES], FAILED_RUN_STATUS],
    );
    return rows.map((row) => ({
      date: row.date,
      succeeded: Number(row.succeeded),
      failed: Number(row.failed),
    }));
  }

  async findOne(scope: AccessScope, id: string): Promise<Option<RunReadModel>> {
    const [reachable, parameters] = this.scopedQuery(scope)
      .select(`${this.alias}.id`)
      .andWhere(`${this.alias}.id = :runId`, { runId: id })
      .getQueryAndParameters();
    const rows: RunReadRow[] = await this.dataSource.query(
      `${READ_MODEL_SQL} WHERE run."id" IN (${reachable})`,
      parameters,
    );
    return rows.length > 0 ? Some(this.mapper.readModelOf(rows[0])) : None;
  }

  /**
   * Through `IDX_automation_run_organization_created`, from the local midnight
   * that starts `from` to the one after `to`; the status is the read model's,
   * so a bot run's outcome is its ledger's, past a cleared chat.
   */
  async countsByDay(scope: AccessScope, range: RunDayRange): Promise<AutomationRunDayCount[]> {
    if (range.from > range.to) return [];
    const values: unknown[] = [range.timeZone, range.from, range.to];
    const where = [
      `run."createdAt" >= ($2::date)::timestamp AT TIME ZONE $1`,
      `run."createdAt" < ($3::date + 1)::timestamp AT TIME ZONE $1`,
    ];
    const tenant = runTenantPredicate(scope, values.length + 1);
    if (tenant) {
      values.push(...tenant.values);
      where.push(tenant.clause);
    }
    const rows: RunDayCountRow[] = await this.dataSource.query(
      `SELECT to_char((run."createdAt" AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS "day",
              run."automationId", a."name" AS "automationName", a."runTarget", a."botId",
              a."deletedAt" IS NOT NULL AS "deleted", ${STATUS_SQL} AS "status",
              run."skipReason", count(*) AS "runs"
         FROM "automation_run" run
         JOIN "automation" a ON a."id" = run."automationId"
         ${STATUS_JOINS}
        WHERE ${where.join(' AND ')}
        GROUP BY 1, 2, 3, 4, 5, 6, 7, 8
        ORDER BY 1, 2`,
      values,
    );
    return rows.map((row) => ({
      day: String(row.day),
      automationId: row.automationId,
      automationName: String(row.automationName),
      runTarget: row.runTarget === 'bot' ? 'bot' : 'session',
      botId: row.botId,
      deleted: Boolean(row.deleted),
      status: String(row.status) as AutomationRunStatus,
      skipReason: row.skipReason ? (String(row.skipReason) as AutomationSkipReason) : null,
      runs: Number(row.runs),
    }));
  }

  async digests(
    scope: AccessScope,
    automationIds: readonly AutomationId[],
    since: Date,
    statuses: readonly AutomationRunStatus[] = LISTED_RUN_STATUSES,
  ): Promise<Map<string, AutomationRunDigest>> {
    const digests = new Map<string, AutomationRunDigest>();
    if (automationIds.length === 0) return digests;
    const { cte, values } = this.scopedRuns(scope, { since }, 'any');
    const rows: RunReadRow[] = await this.dataSource.query(
      `${cte}
       SELECT ranked.*, trace."said" AS "turnSaid", trace."noticeSent" AS "turnNoticeSent",
              trace."noticeFailed" AS "turnNoticeFailed"
         FROM (
         SELECT runs.*,
                row_number() OVER (PARTITION BY "automationId" ORDER BY "createdAt" DESC, "id" DESC) AS "rank",
                count(*) OVER (PARTITION BY "automationId") AS "runCount",
                bool_or("status" = ANY($${values.length + 3})) OVER (PARTITION BY "automationId") AS "running"
           FROM runs
          WHERE "automationId" = ANY($${values.length + 1}) AND "status" = ANY($${values.length + 2})
       ) ranked
       ${ROUTINE_TRACE_JOIN}
       WHERE ranked."rank" <= 6
       ORDER BY ranked."automationId", ranked."rank"`,
      [...values, [...automationIds], [...statuses], [...UNFINISHED_RUN_STATUSES]],
    );
    for (const row of rows) {
      const automationId = row.automationId;
      const digest = digests.get(automationId) ?? {
        running: Boolean(row.running),
        runCount: Number(row.runCount),
        lastRuns: [],
      };
      digest.lastRuns.push(this.mapper.readModelOf(row));
      digests.set(automationId, digest);
    }
    return digests;
  }

  async deleteBefore(cutoff: Date, batch: number): Promise<number> {
    const [, affected]: [unknown, number] = await this.dataSource.query(
      `DELETE FROM "automation_run"
        WHERE ctid = ANY (ARRAY(
          SELECT ctid FROM "automation_run" WHERE "createdAt" < $1 LIMIT $2
        ))`,
      [cutoff, batch],
    );
    return affected ?? 0;
  }
}
