import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { likeContains } from '@oppenheimer/backend-core';
import { OutboxService, VersionConflictException } from '@oppenheimer/backend-ddd';
import type {
  AutomationId,
  AutomationListStatus,
  BotId,
  HostId,
  OrganizationId,
  ProjectId,
} from '@oppenheimer/shared';
import {
  isExternalTriggerSource,
  TRIGGER_SOURCES,
  TRIGGER_SUBJECT_KINDS,
} from '@oppenheimer/shared/automations';
import { None, type Option, Some } from 'oxide.ts';
import { DataSource, type EntityManager, In, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import type { WatchedSubject } from '../../inbound-events/domain/watched-subject.types';
import { AutomationResource } from '../automations.resource';
import type { AutomationEntity } from '../domain/automation.entity';
import { workspaceLimitsOf } from '../domain/automation-limits.policy';
import type { AutomationFacets, AutomationListFilter } from '../domain/automation-read.types';
import { routineActivityEvents } from '../domain/routines/routine-activity.policy';
import type { AutomationRunEntity } from '../domain/runs/automation-run.entity';
import { subjectsOf } from '../domain/triggers/trigger-address.policy';
import { AutomationMapper } from './automation.mapper';
import { AutomationOrmEntity } from './automation.orm-entity';
import type {
  AutomationRepositoryPort,
  AutomationRowsPage,
  DueScheduleDecision,
  FiringContext,
  TriggerCandidate,
} from './automation.repository.port';
import { AutomationRevisionOrmEntity } from './automation-revision.orm-entity';
import { AutomationRunMapper } from './automation-run.mapper';
import {
  countRecentByWorkspaceWithin,
  insertRunWithin,
  lockWorkspaceFiring,
} from './automation-run.repository';
import { AutomationSettingsOrmEntity } from './automation-settings.orm-entity';
import { AutomationTriggerMapper, storedTrack } from './automation-trigger.mapper';
import { AutomationTriggerOrmEntity } from './automation-trigger.orm-entity';
import { AutomationTriggerSubjectOrmEntity } from './automation-trigger-subject.orm-entity';
import { AutomationWebhookOrmEntity } from './automation-webhook.orm-entity';

/** An automation's soonest trigger slot, as `nextRunAt` reads it off its triggers. */
const NEXT_FIRE = `SELECT MIN("slot"."nextFireAt") FROM "automation_trigger" "slot"
   WHERE "slot"."automationId" = automation.id
     AND "slot"."organizationId" = automation."organizationId"`;

/**
 * The automation aggregate's store: the row, its current revision and its
 * triggers are read together and written together, so an automation never
 * exists half-saved and a trigger never points at a revision that is not there.
 */
@Injectable()
export class AutomationRepository
  extends ScopedRepositoryBase<AutomationOrmEntity>
  implements AutomationRepositoryPort
{
  protected readonly resource = AutomationResource;
  protected readonly alias = 'automation';

  constructor(
    @InjectRepository(AutomationOrmEntity)
    protected readonly repository: Repository<AutomationOrmEntity>,
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly mapper: AutomationMapper,
    private readonly runMapper: AutomationRunMapper,
  ) {
    super();
  }

  async insert(entity: AutomationEntity): Promise<void> {
    await this.outbox.transaction(async (manager) => {
      // The revision's foreign key to the automation is checked now and the
      // automation's to its current revision at commit (deferred), so the pair
      // goes in automation first.
      await manager.insert(AutomationOrmEntity, this.mapper.toRecord(entity));
      await manager.insert(
        AutomationRevisionOrmEntity,
        this.mapper.revisionToRecord(entity) as QueryDeepPartialEntity<AutomationRevisionOrmEntity>,
      );
      await this.writeTriggers(manager, entity);
      await this.outbox.stageEvents(manager, [
        ...entity.domainEvents,
        ...routineActivityEvents(entity),
      ]);
    });
    entity.clearEvents();
  }

  async save(entity: AutomationEntity, expectedVersion: number): Promise<'saved' | 'conflict'> {
    const outcome = await this.outbox.transaction(async (manager) => {
      const record = this.mapper.toRecord(entity);
      const [updated]: [{ id: string }[], number] = await manager.query(
        `UPDATE "automation"
            SET "name" = $3, "projectId" = $4, "currentRevisionId" = $5, "pausedAt" = $6,
                "pausedReason" = $7, "deletedAt" = $8, "overlap" = $9, "maxRunsPerHour" = $10,
                "credentialScopes" = $11, "version" = "version" + 1, "updatedAt" = $12
          WHERE "id" = $1 AND "version" = $2
          RETURNING "id"`,
        [
          record.id,
          expectedVersion,
          record.name,
          record.projectId,
          record.currentRevisionId,
          record.pausedAt,
          record.pausedReason,
          record.deletedAt,
          record.overlap,
          record.maxRunsPerHour,
          // A raw jsonb parameter: the driver would send an array as a Postgres array.
          record.credentialScopes === null ? null : JSON.stringify(record.credentialScopes),
          record.updatedAt,
        ],
      );
      if (updated.length === 0) return 'conflict' as const;
      if (entity.hasNewRevision) {
        await manager.insert(
          AutomationRevisionOrmEntity,
          this.mapper.revisionToRecord(
            entity,
          ) as QueryDeepPartialEntity<AutomationRevisionOrmEntity>,
        );
      }
      await this.writeTriggers(manager, entity);
      await this.outbox.stageEvents(manager, [
        ...entity.domainEvents,
        ...routineActivityEvents(entity),
      ]);
      return 'saved' as const;
    });
    // A lost race staged nothing: the change it describes never happened.
    if (outcome === 'saved') entity.clearEvents();
    return outcome;
  }

  async saveForSystem(entity: AutomationEntity): Promise<void> {
    if ((await this.save(entity, entity.version)) === 'conflict') {
      throw new VersionConflictException(
        `automation ${entity.id} is no longer at version ${entity.version}; nothing was written`,
      );
    }
  }

  async page(
    scope: AccessScope,
    filter: AutomationListFilter,
    { page, limit }: { page: number; limit: number },
  ): Promise<AutomationRowsPage> {
    const tallies = await this.faceted(scope, filter)
      .select('COUNT(*)::int', 'all')
      .addSelect('(COUNT(*) FILTER (WHERE automation."pausedAt" IS NULL))::int', 'active')
      .addSelect('(COUNT(*) FILTER (WHERE automation."pausedAt" IS NOT NULL))::int', 'paused')
      .getRawOne<Record<AutomationListStatus, number>>();
    const counts = {
      all: tallies?.all ?? 0,
      active: tallies?.active ?? 0,
      paused: tallies?.paused ?? 0,
    };
    const query = this.faceted(scope, filter);
    if (filter.status === 'active') query.andWhere('automation.pausedAt IS NULL');
    if (filter.status === 'paused') query.andWhere('automation.pausedAt IS NOT NULL');
    if (filter.order === 'next') {
      // The soonest slot first, the paused last.
      query
        .orderBy(
          `CASE WHEN automation."pausedAt" IS NULL THEN (${NEXT_FIRE}) END`,
          'ASC',
          'NULLS LAST',
        )
        .addOrderBy('automation.createdAt', 'ASC');
    } else {
      query.orderBy('automation.createdAt', 'ASC');
    }
    const records = await query
      .addOrderBy('automation.id', 'ASC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getMany();
    return {
      items: await this.assemble(this.dataSource.manager, records),
      total: counts[filter.status],
      counts,
    };
  }

  async facets(
    scope: AccessScope,
    runTarget: AutomationListFilter['runTarget'],
  ): Promise<AutomationFacets> {
    const owner = runTarget === 'bot' ? 'automation."botId"' : 'automation."projectId"';
    const [owners, sources] = await Promise.all([
      this.ofKind(scope, runTarget)
        .select(`DISTINCT ${owner}`, 'owner')
        .getRawMany<{ owner: string }>(),
      this.ofKind(scope, runTarget)
        .innerJoin(
          AutomationTriggerOrmEntity,
          'trigger',
          'trigger.automationId = automation.id AND trigger.organizationId = automation.organizationId',
        )
        .select('DISTINCT trigger.source', 'source')
        .getRawMany<{ source: string }>(),
    ]);
    const used = new Set(sources.map((row) => row.source));
    return {
      owners: owners.map((row) => row.owner).filter((id): id is string => id !== null),
      // In the catalog's order, so the facet lists them the same way every time.
      sources: TRIGGER_SOURCES.filter((source) => used.has(source)),
    };
  }

  async findRoutinesOfBot(scope: AccessScope, botId: BotId): Promise<AutomationEntity[]> {
    // IDX_automation_bot.
    const query = this.live(scope).andWhere('automation.botId = :botId', { botId });
    return this.assemble(this.dataSource.manager, await query.getMany());
  }

  /** The caller's live automations of one kind, in no order: what a page and its tallies count. */
  private ofKind(scope: AccessScope, runTarget: AutomationListFilter['runTarget']) {
    return this.scopedQuery(scope)
      .andWhere('automation.deletedAt IS NULL')
      .andWhere('automation.runTarget = :runTarget', { runTarget });
  }

  /** {@link ofKind} narrowed by every filter but the status, which the pills split. */
  private faceted(scope: AccessScope, filter: AutomationListFilter) {
    const query = this.ofKind(scope, filter.runTarget);
    if (filter.projectId) {
      query.andWhere('automation.projectId = :projectId', { projectId: filter.projectId });
    }
    if (filter.botId) query.andWhere('automation.botId = :botId', { botId: filter.botId });
    if (filter.order === 'next') {
      // Listed by its next run: paused, or a trigger with a slot to come.
      query.andWhere(`(automation."pausedAt" IS NOT NULL OR (${NEXT_FIRE}) IS NOT NULL)`);
    }
    if (filter.trigger) {
      query.andWhere(
        `EXISTS (SELECT 1 FROM "automation_trigger" "listed"
                  WHERE "listed"."automationId" = automation.id
                    AND "listed"."organizationId" = automation."organizationId"
                    AND "listed"."source" = :trigger)`,
        { trigger: filter.trigger },
      );
    }
    if (filter.q) {
      // The name the row shows, or the project it is grouped under.
      query.andWhere(
        `(automation.name ILIKE :pattern ESCAPE '\\'
          OR EXISTS (SELECT 1 FROM "project" "named"
                      WHERE "named"."id" = automation."projectId"
                        AND "named"."organizationId" = automation."organizationId"
                        AND "named"."name" ILIKE :pattern ESCAPE '\\'))`,
        { pattern: likeContains(filter.q) },
      );
    }
    return query;
  }

  /** The caller's live automations, oldest first: what every list narrows. */
  private live(scope: AccessScope) {
    return this.scopedQuery(scope)
      .andWhere('automation.deletedAt IS NULL')
      .orderBy('automation.createdAt', 'ASC');
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<AutomationEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('automation.id = :id', { id })
      .andWhere('automation.deletedAt IS NULL')
      .getOne();
    return this.one(record);
  }

  async findOneByIdForSystem(id: AutomationId): Promise<Option<AutomationEntity>> {
    return this.one(await this.repository.findOneBy({ id }));
  }

  async findManyByIdForSystem(ids: readonly string[]): Promise<AutomationEntity[]> {
    if (ids.length === 0) return [];
    // allow(unscoped-read): the run-limit sweep asks for the runs it found live, of every workspace at once
    const records = await this.repository.findBy({ id: In([...ids]) });
    return this.assemble(this.dataSource.manager, records);
  }

  async findOneClaimedByRunForSystem(runId: string): Promise<Option<AutomationEntity>> {
    const [run]: { automationId: AutomationId; revisionId: string }[] = await this.repository.query(
      `SELECT "automationId", "revisionId" FROM "automation_run"
        WHERE "id" = $1 AND "outcome" = 'pending' AND "claimedAt" IS NOT NULL`,
      [runId],
    );
    if (!run) return None;
    const record = await this.repository.findOneBy({ id: run.automationId });
    return this.one(record && { ...record, currentRevisionId: run.revisionId });
  }

  async findWatchedSubjects(
    source: string,
    only?: { organizationId: OrganizationId; subjectRef: string },
  ): Promise<WatchedSubject[]> {
    // IDX_automation_trigger_subject_lookup serves the one-subject read.
    const narrowed = only ? ` AND subject."organizationId" = $3 AND subject."subjectRef" = $4` : '';
    const rows: {
      organizationId: OrganizationId;
      subjectRef: string;
      triggerId: string;
      filter: unknown;
      track: unknown;
    }[] = await this.dataSource.query(
      `SELECT subject."organizationId", subject."subjectRef", trigger.id AS "triggerId",
                trigger.config -> 'filter' AS filter, trigger.config -> 'track' AS track
         FROM automation_trigger trigger
         JOIN automation_trigger_subject subject ON subject."triggerId" = trigger.id
         JOIN automation ON automation.id = trigger."automationId"
        WHERE trigger.source = $1
          AND subject."subjectKind" = $2
          AND automation."deletedAt" IS NULL
          AND automation."pausedAt" IS NULL${narrowed}`,
      [source, subjectKindOf(source), ...(only ? [only.organizationId, only.subjectRef] : [])],
    );
    const bySubject = new Map<string, WatchedSubject>();
    for (const row of rows) {
      const key = `${row.organizationId}:${row.subjectRef}`;
      const watched = bySubject.get(key) ?? {
        organizationId: row.organizationId,
        subjectRef: row.subjectRef,
        filters: [],
        tracked: [],
      };
      const filter = row.filter as { op?: unknown; value?: unknown } | null;
      const value =
        filter?.op === 'equals' && typeof filter.value === 'string' ? filter.value : null;
      const track = storedTrack(row.track);
      if (track) watched.tracked.push({ triggerId: row.triggerId, query: value, track });
      else if (!watched.filters.includes(value)) watched.filters.push(value);
      bySubject.set(key, watched);
    }
    return [...bySubject.values()];
  }

  async findEventCandidates(
    organizationId: OrganizationId,
    source: string,
    eventType: string,
    subjectRef: string,
  ): Promise<TriggerCandidate[]> {
    // IDX_automation_trigger_subject_lookup finds the triggers watching the
    // subject; IDX_automation_trigger_match narrows them to this event.
    const triggers = await this.dataSource
      .getRepository(AutomationTriggerOrmEntity)
      .createQueryBuilder('trigger')
      .innerJoin(
        AutomationTriggerSubjectOrmEntity,
        'subject',
        'subject.triggerId = trigger.id AND subject.organizationId = :organizationId AND subject.subjectKind = :kind AND subject.subjectRef = :subjectRef',
        { organizationId, kind: subjectKindOf(source), subjectRef },
      )
      .innerJoin(AutomationOrmEntity, 'automation', 'automation.id = trigger.automationId')
      .where('trigger.organizationId = :organizationId', { organizationId })
      .andWhere('trigger.source = :source', { source })
      .andWhere('trigger.eventType = :eventType', { eventType })
      .andWhere('automation.deletedAt IS NULL')
      .getMany();
    if (triggers.length === 0) return [];
    const automations = await this.assemble(
      this.dataSource.manager,
      await this.repository.findBy({ id: In([...new Set(triggers.map((t) => t.automationId))]) }),
    );
    const byId = new Map(automations.map((automation) => [automation.id, automation]));
    return triggers.flatMap((record) => {
      const automation = byId.get(record.automationId);
      const trigger = automation?.triggers.find((candidate) => candidate.id === record.id);
      return automation && trigger ? [{ automation, trigger }] : [];
    });
  }

  async fireDueSchedules(
    now: Date,
    batch: number,
    since: Date,
    decide: (
      candidate: TriggerCandidate,
      scheduledFor: Date,
      context: FiringContext,
    ) => DueScheduleDecision,
    correlationId: string,
  ): Promise<AutomationRunEntity[]> {
    // Every statement of the tick runs on this transaction's connection: it
    // borrows no other from the pool while it holds the claim, and its counts
    // see the runs it has just inserted.
    return this.outbox.transaction(async (manager) => {
      // IDX_automation_trigger_due. SKIP LOCKED: two replicas ticking in the
      // same minute claim disjoint triggers, and the firing key makes a slot
      // one run even if a claim were ever repeated. NO KEY UPDATE, not UPDATE:
      // the tick only rewrites `nextFireAt`, and FOR UPDATE would conflict with
      // the KEY SHARE lock every run insert takes on its trigger through
      // FK_automation_run_trigger — an event firing, holding its workspace's
      // firing lock, would wait on this claim while the tick waits on that lock.
      const due: AutomationTriggerOrmEntity[] = await manager
        .getRepository(AutomationTriggerOrmEntity)
        .createQueryBuilder('trigger')
        .where('trigger.nextFireAt IS NOT NULL AND trigger.nextFireAt <= :now', { now })
        .orderBy('trigger.nextFireAt', 'ASC')
        .limit(batch)
        .setLock('for_no_key_update')
        .setOnLocked('skip_locked')
        .getMany();
      if (due.length === 0) return [];
      const organizationIds = [...new Set(due.map((trigger) => trigger.organizationId))].sort();
      await lockWorkspaceFiring(manager, organizationIds);
      const automations = await this.assemble(
        manager,
        await manager.findBy(AutomationOrmEntity, {
          id: In([...new Set(due.map((trigger) => trigger.automationId))]),
        }),
      );
      const settings = await manager.findBy(AutomationSettingsOrmEntity, {
        organizationId: In(organizationIds),
      });
      // Counted after the locks: a firing that committed while we waited is in it.
      const counts = await countRecentByWorkspaceWithin(manager, organizationIds, since);
      const byId = new Map(automations.map((automation) => [automation.id, automation]));
      const limitsByWorkspace = new Map(
        settings.map((record) => [record.organizationId, workspaceLimitsOf(record)]),
      );
      const runs: AutomationRunEntity[] = [];
      const nextFireAt: (Date | null)[] = [];
      for (const record of due) {
        const automation = byId.get(record.automationId);
        const trigger = automation?.triggers.find((candidate) => candidate.id === record.id);
        const scheduledFor = new Date(record.nextFireAt as Date);
        const decision: DueScheduleDecision =
          automation && trigger
            ? decide({ automation, trigger }, scheduledFor, {
                workspace: limitsByWorkspace.get(automation.organizationId) ?? {},
                recent: {
                  automation: counts.byAutomation.get(automation.id) ?? 0,
                  workspace: counts.byWorkspace.get(automation.organizationId) ?? 0,
                },
              })
            : { run: null, nextFireAt: null };
        if (
          decision.run &&
          (await insertRunWithin(
            manager,
            this.outbox,
            this.runMapper,
            decision.run,
            correlationId,
          )) &&
          decision.run.isPending
        ) {
          // A queued run counts against the caps for the rest of the batch.
          const { automationId, organizationId } = decision.run;
          counts.byAutomation.set(automationId, (counts.byAutomation.get(automationId) ?? 0) + 1);
          counts.byWorkspace.set(organizationId, (counts.byWorkspace.get(organizationId) ?? 0) + 1);
          runs.push(decision.run);
        }
        nextFireAt.push(decision.nextFireAt);
      }
      // The whole claim's next times in one statement: the workspaces' firing
      // locks are held until it commits.
      await manager.query(
        `UPDATE "automation_trigger" t SET "nextFireAt" = next."at", "updatedAt" = $3
           FROM unnest($1::uuid[], $2::timestamptz[]) AS next("id", "at")
          WHERE t."id" = next."id"`,
        [due.map((record) => record.id), nextFireAt, now],
      );
      return runs;
    });
  }

  async findLiveOnHostForSystem(hostId: HostId): Promise<AutomationEntity[]> {
    const records = await this.repository
      .createQueryBuilder('automation')
      .innerJoin(
        AutomationRevisionOrmEntity,
        'revision',
        'revision.id = automation.currentRevisionId',
      )
      .where('revision.hostId = :hostId', { hostId })
      .andWhere('automation.deletedAt IS NULL')
      .getMany();
    return this.assemble(this.dataSource.manager, records);
  }

  async findLiveInProjectForSystem(
    organizationId: OrganizationId,
    projectId: ProjectId,
  ): Promise<AutomationEntity[]> {
    // IDX_automation_project ("organizationId", "projectId").
    const records = await this.repository
      .createQueryBuilder('automation')
      .where('automation.organizationId = :organizationId', { organizationId })
      .andWhere('automation.projectId = :projectId', { projectId })
      .andWhere('automation.deletedAt IS NULL')
      .getMany();
    return this.assemble(this.dataSource.manager, records);
  }

  async findRoutinesOfBotForSystem(
    organizationId: OrganizationId,
    botId: BotId,
  ): Promise<AutomationEntity[]> {
    // IDX_automation_bot.
    const records = await this.repository
      .createQueryBuilder('automation')
      .where('automation.organizationId = :organizationId', { organizationId })
      .andWhere('automation.botId = :botId', { botId })
      .andWhere('automation.deletedAt IS NULL')
      .orderBy('automation.createdAt', 'ASC')
      .getMany();
    return this.assemble(this.dataSource.manager, records);
  }

  async eraseWorkspace(organizationId: OrganizationId): Promise<void> {
    // Runs, revisions and triggers cascade with their automation.
    await this.repository.delete({ organizationId });
  }

  /** Replace the trigger set and its subjects. Runs keep their trigger id until it goes (SET NULL). */
  private async writeTriggers(manager: EntityManager, entity: AutomationEntity): Promise<void> {
    const kept = entity.triggers.map((trigger) => trigger.id);
    await manager
      .createQueryBuilder()
      .delete()
      .from(AutomationTriggerOrmEntity)
      .where('"automationId" = :id', { id: entity.id })
      .andWhere(kept.length > 0 ? '"id" NOT IN (:...kept)' : 'TRUE', { kept })
      .execute();
    if (kept.length > 0) {
      const rows = entity.triggers.map((trigger) =>
        AutomationTriggerMapper.toRecord(entity, trigger),
      );
      // One statement for the set, not one per trigger: at most
      // MAX_AUTOMATION_TRIGGERS rows, each id once.
      await manager.query(
        `INSERT INTO "automation_trigger"
           ("id", "organizationId", "automationId", "position", "source", "eventType", "config",
            "timezone", "nextFireAt", "createdAt", "updatedAt")
         SELECT t."id", $1, $2, t."position", t."source", t."eventType", t."config"::jsonb,
                t."timezone", t."nextFireAt", $10, $10
           FROM unnest($3::uuid[], $4::integer[], $5::varchar[], $6::varchar[], $7::text[],
                       $8::varchar[], $9::timestamptz[])
             AS t("id", "position", "source", "eventType", "config", "timezone", "nextFireAt")
         ON CONFLICT ("id") DO UPDATE SET
           "position" = EXCLUDED."position", "source" = EXCLUDED."source",
           "eventType" = EXCLUDED."eventType", "config" = EXCLUDED."config",
           "timezone" = EXCLUDED."timezone", "nextFireAt" = EXCLUDED."nextFireAt",
           "updatedAt" = EXCLUDED."updatedAt"`,
        [
          entity.organizationId,
          entity.id,
          rows.map((row) => row.id),
          rows.map((row) => row.position),
          rows.map((row) => row.source),
          rows.map((row) => row.eventType),
          rows.map((row) => JSON.stringify(row.config)),
          rows.map((row) => row.timezone),
          rows.map((row) => row.nextFireAt),
          entity.updatedAt,
        ],
      );
      await manager.delete(AutomationTriggerSubjectOrmEntity, { triggerId: In(kept) });
      const subjects = entity.triggers.flatMap((trigger) =>
        subjectsOf(trigger).map((subject) => ({
          ...subject,
          triggerId: trigger.id,
          organizationId: entity.organizationId,
        })),
      );
      if (subjects.length > 0) await manager.insert(AutomationTriggerSubjectOrmEntity, subjects);
    }
    // A routine's URL goes with its webhook trigger, in the same transaction,
    // so a webhook added back later gets a new one.
    if (!entity.triggers.some((trigger) => trigger.source === 'webhook')) {
      await manager.delete(AutomationWebhookOrmEntity, {
        organizationId: entity.organizationId,
        automationId: entity.id,
      });
    }
  }

  private async one(record: AutomationOrmEntity | null): Promise<Option<AutomationEntity>> {
    if (!record) return None;
    const [entity] = await this.assemble(this.dataSource.manager, [record]);
    return entity ? Some(entity) : None;
  }

  /** Each automation whole: its current revision and its triggers, two queries for a list. */
  private async assemble(
    manager: EntityManager,
    records: AutomationOrmEntity[],
  ): Promise<AutomationEntity[]> {
    if (records.length === 0) return [];
    const [revisions, triggers] = await Promise.all([
      manager.findBy(AutomationRevisionOrmEntity, {
        id: In(records.map((record) => record.currentRevisionId)),
      }),
      manager.findBy(AutomationTriggerOrmEntity, {
        automationId: In(records.map((record) => record.id)),
      }),
    ]);
    const revisionById = new Map(revisions.map((revision) => [revision.id, revision]));
    const triggersOf = new Map<string, AutomationTriggerOrmEntity[]>();
    for (const trigger of triggers) {
      const own = triggersOf.get(trigger.automationId);
      if (own) own.push(trigger);
      else triggersOf.set(trigger.automationId, [trigger]);
    }
    return records.flatMap((record) => {
      const revision = revisionById.get(record.currentRevisionId);
      if (!revision) return [];
      return [this.mapper.toDomain(record, revision, triggersOf.get(record.id) ?? [])];
    });
  }
}

/** The subject kind a source's triggers watch; an unknown source watches nothing. */
function subjectKindOf(source: string): string {
  return isExternalTriggerSource(source) ? TRIGGER_SUBJECT_KINDS[source] : '';
}
