import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { OutboxService } from '@oppenheimer/backend-ddd';
import type { TaskStatus } from '@oppenheimer/shared';
import type { PlanSummaryTask } from '@oppenheimer/shared/plan';
import { None, type Option, Some } from 'oxide.ts';
import { type EntityManager, In, Repository, type SelectQueryBuilder } from 'typeorm';
import type { TaskEntity, TaskSessionLink } from '../domain/task.entity';
import { rankBetween } from '../domain/task-rank.policy';
import { PlanEventMapper } from '../plan-event.mapper';
import { SUMMARY_COLUMNS, TaskMapper } from '../task.mapper';
import { TaskResource } from '../tasks.resource';
import { PlanEventOrmEntity } from './plan-event.orm-entity';
import { TaskOrmEntity } from './task.orm-entity';
import type {
  TaskAttachOutcome,
  TaskBreakdown,
  TaskColumnFilter,
  TaskColumnPage,
  TaskCounts,
  TaskInsertOutcome,
  TaskListFilter,
  TaskListKey,
  TaskListPage,
  TaskMoveOutcome,
  TaskPlacement,
  TaskRepositoryPort,
  TaskWriteOutcome,
  TodoDayFilter,
} from './task.repository.port';
import { TaskSessionOrmEntity } from './task-session.orm-entity';

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const RANK_CONSTRAINT = 'UQ_task_rank';
const IDEMPOTENCY_CONSTRAINT = 'UQ_task_idempotency_key';
const SESSION_KEY = 'FK_task_session_session';
/** Two writers into one gap is rare; three in a row is a bug, and is reported. */
const RANK_ATTEMPTS = 3;

/** The position was not in the column; thrown inside a transaction to roll it back. */
class StalePosition extends Error {}

/** The row no longer holds the version the writer named; thrown to roll the write back. */
class VersionConflict extends Error {}

@Injectable()
export class TaskRepository
  extends ScopedRepositoryBase<TaskOrmEntity>
  implements TaskRepositoryPort
{
  protected readonly resource = TaskResource;
  protected readonly alias = 'task';

  constructor(
    @InjectRepository(TaskOrmEntity)
    protected readonly repository: Repository<TaskOrmEntity>,
    private readonly mapper: TaskMapper,
    private readonly events: PlanEventMapper,
    private readonly outbox: OutboxService,
  ) {
    super();
  }

  async findSummaryTasks(scope: AccessScope, filter: TaskListFilter): Promise<PlanSummaryTask[]> {
    const records = await this.listQuery(scope, filter)
      .select(SUMMARY_COLUMNS.map((column) => `task.${column}`))
      .orderBy('task.status', 'ASC')
      .addOrderBy('task.rank', 'ASC')
      .getMany();
    return records.map((record) => this.mapper.toSummaryTask(record));
  }

  async findPage(
    scope: AccessScope,
    filter: TaskListFilter,
    limit: number,
    after?: TaskListKey,
  ): Promise<TaskListPage> {
    // UQ_task_rank ("organizationId", status, rank) is the whole list in board
    // order, and (status, rank) is unique in an organization, so it is the
    // whole keyset. A narrow filter starts from its own index instead:
    // IDX_task_due for a window or a day's due dates, IDX_task_focus for a
    // day's TODO dates, IDX_task_awaiting_triage for the Inbox's.
    const page = this.listQuery(scope, filter)
      .orderBy('task.status', 'ASC')
      .addOrderBy('task.rank', 'ASC')
      .limit(limit + 1);
    if (after) {
      page.andWhere('(task.status, task.rank) > (:afterStatus, :afterRank)', {
        afterStatus: after.status,
        afterRank: after.rank,
      });
    }
    const [records, total] = await Promise.all([
      page.getMany(),
      this.listQuery(scope, filter).getCount(),
    ]);
    const items = records.slice(0, limit);
    const links = await this.linksOf(items);
    const last = items[items.length - 1];
    return {
      items: items.map((record) => this.mapper.toDomain(record, links.get(record.id))),
      total,
      next: records.length > limit && last ? { status: last.status, rank: last.rank } : null,
    };
  }

  /** The caller's tasks under every filter of the list; each one narrows. */
  private listQuery(scope: AccessScope, filter: TaskListFilter) {
    const query = this.scopedQuery(scope);
    if (filter.projectId) query.andWhere('task.projectId = :projectId', filter);
    if (filter.milestoneId) query.andWhere('task.milestoneId = :milestoneId', filter);
    if (filter.dueFrom) query.andWhere('task.dueDate >= :dueFrom', filter);
    if (filter.dueTo) query.andWhere('task.dueDate <= :dueTo', filter);
    if (filter.statuses) {
      query.andWhere('task.status IN (:...statuses)', { statuses: filter.statuses });
    }
    if (filter.blocked !== undefined) {
      query.andWhere(
        filter.blocked ? 'task.blockedReason IS NOT NULL' : 'task.blockedReason IS NULL',
      );
    }
    if (filter.blockedOrDoing !== undefined) {
      const either = `(task.blockedReason IS NOT NULL OR task.status = 'doing')`;
      query.andWhere(filter.blockedOrDoing ? either : `NOT ${either}`);
    }
    if (filter.awaitingTriage !== undefined) {
      // CHK_task_triage: only an agent's task is ever untriaged.
      query.andWhere(
        filter.awaitingTriage
          ? `task.triagedAt IS NULL AND task.status <> 'done'`
          : `NOT (task.triagedAt IS NULL AND task.status <> 'done')`,
      );
    }
    if (filter.sessionId) {
      query.andWhere(
        `task.id IN (SELECT link."taskId" FROM task_session link
                      WHERE link."organizationId" = task."organizationId"
                        AND link."sessionId" = :sessionId)`,
        filter,
      );
    }
    if (filter.todo) this.onTodoDay(query, filter.todo);
    return query;
  }

  /**
   * `todoReasonsOf` (`@oppenheimer/shared/plan`) in SQL: a task it gives any
   * reason, and no other; the integration spec holds the two to the same
   * answer. Every branch starts from a due or a TODO date, so the day reads
   * through IDX_task_due and IDX_task_focus, never the whole board. On a day
   * before today nothing open comes along, so those branches are left out
   * rather than compared in the database.
   */
  private onTodoDay(query: SelectQueryBuilder<TaskOrmEntity>, todo: TodoDayFilter) {
    const upcoming = todo.day >= todo.today;
    // Ticked done on the day, in the reader's zone.
    const doneThatDay = `(task.status = 'done'
      AND task.completedAt >= (CAST(:todoDay AS date)::timestamp AT TIME ZONE :todoZone)
      AND task.completedAt < ((CAST(:todoDay AS date) + 1)::timestamp AT TIME ZONE :todoZone))`;
    const carried = upcoming ? `(task.status <> 'done' OR ${doneThatDay})` : doneThatDay;
    const overdue = upcoming
      ? `((task.status <> 'done' AND task.dueDate < CAST(:todoToday AS date)) OR ${doneThatDay})`
      : doneThatDay;
    query.andWhere(
      `NOT task.offTodo AND (
        task.dueDate = CAST(:todoDay AS date)
        OR task.focusDate = CAST(:todoDay AS date)
        OR (task.focusDate < CAST(:todoDay AS date) AND ${carried})
        OR (task.dueDate < CAST(:todoDay AS date) AND ${overdue}))`,
      { todoDay: todo.day, todoToday: todo.today, todoZone: todo.timeZone },
    );
  }

  async findBreakdown(scope: AccessScope): Promise<TaskBreakdown> {
    // One pass over the caller's tasks, grouped twice: per project (every
    // task has one) and per milestone (those that have one).
    const rows = await this.scopedQuery(scope)
      .select('task.projectId', 'projectId')
      .addSelect('task.milestoneId', 'milestoneId')
      .addSelect('count(*)::int', 'total')
      .addSelect(`count(*) FILTER (WHERE task.status = 'done')::int`, 'done')
      .groupBy('GROUPING SETS ((task.projectId), (task.milestoneId))')
      .getRawMany<{
        projectId: string | null;
        milestoneId: string | null;
        total: number;
        done: number;
      }>();
    const projects: TaskBreakdown['projects'] = [];
    const milestones: TaskBreakdown['milestones'] = [];
    for (const row of rows) {
      const tally = { total: row.total, done: row.done };
      if (row.projectId) projects.push({ projectId: row.projectId, ...tally });
      else if (row.milestoneId) milestones.push({ milestoneId: row.milestoneId, ...tally });
    }
    return {
      total: projects.reduce((sum, row) => sum + row.total, 0),
      projects,
      milestones,
    };
  }

  async findColumnPage(
    scope: AccessScope,
    status: TaskStatus,
    filter: TaskColumnFilter,
    limit: number,
    afterRank?: string,
  ): Promise<TaskColumnPage> {
    // UQ_task_rank ("organizationId", status, rank) is the column in board
    // order; narrowed to projects, IDX_task_project_column adds the project
    // ahead of it. The rank is unique in an organization's column, so it is the
    // whole keyset.
    const column = () =>
      this.filteredQuery(scope, filter).andWhere('task.status = :status', { status });
    const page = column()
      .orderBy('task.rank', 'ASC')
      .limit(limit + 1);
    if (afterRank) page.andWhere('task.rank > :afterRank', { afterRank });
    const [records, total] = await Promise.all([page.getMany(), column().getCount()]);
    const items = records.slice(0, limit);
    const links = await this.linksOf(items);
    const last = items[items.length - 1];
    return {
      items: items.map((record) => this.mapper.toDomain(record, links.get(record.id))),
      total,
      nextRank: records.length > limit && last ? last.rank : null,
    };
  }

  async findCounts(
    scope: AccessScope,
    filter: TaskColumnFilter,
    today: string,
  ): Promise<TaskCounts> {
    const query = this.filteredQuery(scope, filter)
      .select(`count(*) FILTER (WHERE task.status <> 'done')::int`, 'open')
      .addSelect(`count(*) FILTER (WHERE task.status = 'doing')::int`, 'doing')
      .addSelect(`count(*) FILTER (WHERE task.status = 'done')::int`, 'done')
      // A date column compared with the reader's day: due that day is not overdue.
      .addSelect(
        `count(*) FILTER (WHERE task.status <> 'done' AND task.dueDate < CAST(:today AS date))::int`,
        'overdue',
      )
      .setParameter('today', today);
    const row = await query.getRawOne<TaskCounts>();
    return {
      open: row?.open ?? 0,
      doing: row?.doing ?? 0,
      done: row?.done ?? 0,
      overdue: row?.overdue ?? 0,
    };
  }

  /** The caller's tasks narrowed as the board is: to its projects and its milestone, when set. */
  private filteredQuery(scope: AccessScope, filter: TaskColumnFilter) {
    const query = this.scopedQuery(scope);
    if (filter.projectIds) {
      query.andWhere('task.projectId IN (:...projectIds)', { projectIds: filter.projectIds });
    }
    if (filter.milestoneId) {
      query.andWhere('task.milestoneId = :milestoneId', { milestoneId: filter.milestoneId });
    }
    return query;
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<TaskEntity>> {
    const record = await this.scopedQuery(scope).andWhere('task.id = :id', { id }).getOne();
    if (!record) return None;
    const links = await this.linksOf([record]);
    return Some(this.mapper.toDomain(record, links.get(record.id)));
  }

  async insert(task: TaskEntity, placement: TaskPlacement): Promise<TaskInsertOutcome> {
    try {
      const outcome = await this.placing(task, async (manager) => {
        task.place(placement.status, await this.rankFor(manager, task, placement), new Date());
        await manager.getRepository(TaskOrmEntity).insert(this.mapper.toPersistence(task));
      });
      return outcome === 'version-conflict' ? 'placed' : outcome;
    } catch (error) {
      if (!task.idempotencyKey || !violated(error, UNIQUE_VIOLATION, IDEMPOTENCY_CONSTRAINT)) {
        throw error;
      }
      // A retry of a create that already landed: answer the task it made.
      const existing = await this.repository.findOne({
        select: { id: true },
        where: { organizationId: task.organizationId, idempotencyKey: task.idempotencyKey },
      });
      if (!existing) throw error;
      return { existingId: existing.id };
    }
  }

  async saveFields(task: TaskEntity): Promise<TaskWriteOutcome> {
    return this.writing(task, (manager) =>
      this.writeRow(manager, task, {
        title: task.title,
        notes: task.notes,
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        focusDate: task.focusDate,
        offTodo: task.offTodo,
        priority: task.priority,
        projectId: task.projectId,
        milestoneId: task.milestoneId,
        blockedReason: task.blockedReason,
        blockedAt: task.blockedAt,
        ...triaged(task),
      }),
    );
  }

  async saveTriage(task: TaskEntity): Promise<void> {
    await this.writing(task, (manager) => this.writeRow(manager, task, triaged(task)));
  }

  move(task: TaskEntity, placement: TaskPlacement): Promise<TaskMoveOutcome> {
    return this.placing(task, async (manager) => {
      task.place(placement.status, await this.rankFor(manager, task, placement), new Date());
      await this.writePlace(manager, task);
    });
  }

  async delete(task: TaskEntity): Promise<TaskWriteOutcome> {
    task.remove();
    return this.writing(task, async (manager) => {
      const query = manager
        .createQueryBuilder()
        .delete()
        .from(TaskOrmEntity)
        .where('id = :id AND "organizationId" = :organizationId', {
          id: task.id,
          organizationId: task.organizationId,
        });
      if (task.expectedVersion !== null) {
        query.andWhere('version = :expected', { expected: task.expectedVersion });
      }
      const result = await query.execute();
      if (result.affected !== 1) throw new VersionConflict();
    });
  }

  async attach(
    task: TaskEntity,
    link: TaskSessionLink,
    seenStatus: TaskStatus,
  ): Promise<TaskAttachOutcome> {
    try {
      await this.withRankRetry(() =>
        this.outbox.transaction(async (manager) => {
          // The row's status as it is now, under a lock a concurrent move waits on.
          const [locked]: { status: TaskStatus; rank: string }[] = await manager.query(
            `SELECT status, rank FROM task WHERE id = $1 AND "organizationId" = $2 FOR UPDATE`,
            [task.id, task.organizationId],
          );
          if (!locked) return;
          task.syncPlace(locked.status, locked.rank, task.updatedAt);
          await manager
            .createQueryBuilder()
            .insert()
            .into(TaskSessionOrmEntity)
            .values(this.mapper.toLinkRecord(task, link))
            .orIgnore()
            .execute();
          if (task.startsWorkOnAttach(seenStatus)) {
            const placement: TaskPlacement = { status: 'doing', after: { kind: 'first' } };
            task.place('doing', await this.rankFor(manager, task, placement), new Date());
            await this.writePlace(manager, task, triaged(task));
          } else {
            await this.writeRow(manager, task, triaged(task));
          }
          task.attach(link);
          await this.logAndStage(manager, task);
        }),
      );
      task.clearEvents();
      task.clearChanges();
      return 'attached';
    } catch (error) {
      task.clearEvents();
      task.clearChanges();
      if (violated(error, FOREIGN_KEY_VIOLATION, SESSION_KEY)) return 'session-not-found';
      throw error;
    }
  }

  async detach(task: TaskEntity, sessionId: string): Promise<void> {
    task.detach();
    await this.writing(task, async (manager) => {
      await manager
        .getRepository(TaskSessionOrmEntity)
        .delete({ organizationId: task.organizationId, taskId: task.id, sessionId });
      await this.writeRow(manager, task, {});
    });
  }

  /**
   * One write in a transaction with the changes it logs and the events it owes.
   * `version-conflict` when the writer named a version the row no longer holds.
   */
  private async writing(
    task: TaskEntity,
    work: (manager: EntityManager) => Promise<void>,
  ): Promise<TaskWriteOutcome> {
    try {
      await this.outbox.transaction(async (manager) => {
        await work(manager);
        await this.logAndStage(manager, task);
      });
      return 'saved';
    } catch (error) {
      if (error instanceof VersionConflict) return 'version-conflict';
      throw error;
    } finally {
      task.clearEvents();
      task.clearChanges();
    }
  }

  /** Run a placement in a transaction, again when another writer took the same key. */
  private async placing(
    task: TaskEntity,
    work: (manager: EntityManager) => Promise<void>,
  ): Promise<'placed' | 'stale-position' | 'version-conflict'> {
    try {
      await this.withRankRetry(() =>
        this.outbox.transaction(async (manager) => {
          await work(manager);
          await this.logAndStage(manager, task);
        }),
      );
      return 'placed';
    } catch (error) {
      if (error instanceof StalePosition) return 'stale-position';
      if (error instanceof VersionConflict) return 'version-conflict';
      throw error;
    } finally {
      task.clearEvents();
      task.clearChanges();
    }
  }

  /**
   * Update the task's row and bump its version, only while it holds the version
   * the writer named when it named one.
   */
  private async writeRow(
    manager: EntityManager,
    task: TaskEntity,
    set: Partial<Omit<TaskOrmEntity, 'version'>>,
  ): Promise<void> {
    const query = manager
      .createQueryBuilder()
      .update(TaskOrmEntity)
      .set({ ...set, version: () => 'version + 1' })
      .where('id = :id AND "organizationId" = :organizationId', {
        id: task.id,
        organizationId: task.organizationId,
      });
    if (task.expectedVersion !== null) {
      query.andWhere('version = :expected', { expected: task.expectedVersion });
    }
    const result = await query.execute();
    if (result.affected !== 1) throw new VersionConflict();
  }

  /** The task's changes to `plan_event`, and its events and one per change to the outbox, on the write's manager. */
  private async logAndStage(manager: EntityManager, task: TaskEntity): Promise<void> {
    const subject = { organizationId: task.organizationId, type: 'task' as const, id: task.id };
    const records = task.changesToLog.map((change) => this.events.toRecord(subject, change));
    if (records.length > 0) await manager.getRepository(PlanEventOrmEntity).save(records);
    await this.outbox.stageEvents(manager, [...task.domainEvents, ...task.activityEvents()]);
  }

  private async withRankRetry(attempt: () => Promise<void>): Promise<void> {
    for (let tries = 1; ; tries += 1) {
      try {
        return await attempt();
      } catch (error) {
        // The midpoint is read again on the next try, and the task that took
        // this key is then one of its neighbours.
        if (tries < RANK_ATTEMPTS && violated(error, UNIQUE_VIOLATION, RANK_CONSTRAINT)) continue;
        throw error;
      }
    }
  }

  /** A key for `task` at `placement`, read from the column's rows other than its own. */
  private async rankFor(
    manager: EntityManager,
    task: TaskEntity,
    placement: TaskPlacement,
  ): Promise<string> {
    const column = [task.organizationId, placement.status, task.id];
    const neighbour = async (where: string, order: 'ASC' | 'DESC', extra: unknown[] = []) => {
      const rows: { rank: string }[] = await manager.query(
        `SELECT rank FROM task
          WHERE "organizationId" = $1 AND status = $2 AND id <> $3 ${where}
          ORDER BY rank ${order} LIMIT 1`,
        [...column, ...extra],
      );
      return rows[0]?.rank ?? null;
    };

    switch (placement.after.kind) {
      case 'first':
        return rankBetween('', await neighbour('', 'ASC'));
      case 'last':
        return rankBetween((await neighbour('', 'DESC')) ?? '', null);
      case 'task': {
        const above = await neighbour('AND id = $4', 'ASC', [placement.after.taskId]);
        if (above === null) throw new StalePosition();
        return rankBetween(above, await neighbour('AND rank > $4', 'ASC', [above]));
      }
    }
  }

  private async writePlace(
    manager: EntityManager,
    task: TaskEntity,
    also: Partial<TaskOrmEntity> = {},
  ): Promise<void> {
    await this.writeRow(manager, task, {
      ...also,
      status: task.status,
      rank: task.rank,
      completedAt: task.completedAt,
      blockedReason: task.blockedReason,
      blockedAt: task.blockedAt,
    });
  }

  /**
   * The links of tasks the caller already reached through the scoped read. Never
   * called with a task that did not come from one. The ids go in grouped by
   * their workspace, so each group reads PK_task_session ("organizationId",
   * "taskId", …) from its leading key; the task id alone scans the table.
   * A read across workspaces (a bypass scope) is one group per workspace.
   */
  private async linksOf(
    tasks: readonly Pick<TaskOrmEntity, 'id' | 'organizationId'>[],
  ): Promise<Map<string, TaskSessionOrmEntity[]>> {
    const byTask = new Map<string, TaskSessionOrmEntity[]>();
    if (tasks.length === 0) return byTask;
    const idsByOrganization = new Map<string, string[]>();
    for (const task of tasks) {
      const ids = idsByOrganization.get(task.organizationId) ?? [];
      ids.push(task.id);
      idsByOrganization.set(task.organizationId, ids);
    }
    const rows = await this.repository.manager.getRepository(TaskSessionOrmEntity).find({
      where: [...idsByOrganization].map(([organizationId, taskIds]) => ({
        organizationId,
        taskId: In(taskIds),
      })),
    });
    for (const row of rows) {
      const list = byTask.get(row.taskId) ?? [];
      list.push(row);
      byTask.set(row.taskId, list);
    }
    return byTask;
  }
}

/**
 * When the task was taken up, for a write that may have done it; nothing when it
 * waits, so a write from a copy loaded before someone took it up never puts it
 * back in the Inbox.
 */
function triaged(task: TaskEntity): Partial<TaskOrmEntity> {
  return task.triagedAt ? { triagedAt: task.triagedAt } : {};
}

function violated(error: unknown, code: string, constraint: string): boolean {
  const driver = (error as { driverError?: { code?: string; constraint?: string } }).driverError;
  const own = error as { code?: string; constraint?: string };
  return (
    (driver?.code ?? own.code) === code && (driver?.constraint ?? own.constraint) === constraint
  );
}
