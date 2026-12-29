import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import type { PlanSummaryTask } from '@oppenheimer/shared/plan';
import { TaskEntity, type TaskSessionLink } from '../domain/task.entity';
import { TaskOrmEntity } from './task.orm-entity';
import { TaskSessionOrmEntity } from './task-session.orm-entity';

/** The task columns the plan summary reads, and no others. */
export const SUMMARY_COLUMNS = [
  'id',
  'projectId',
  'milestoneId',
  'status',
  'title',
  'dueDate',
  'blockedReason',
] as const satisfies readonly (keyof PlanSummaryTask & keyof TaskOrmEntity)[];

type SummaryRecord = Pick<TaskOrmEntity, (typeof SUMMARY_COLUMNS)[number]>;

@Injectable()
export class TaskMapper implements PersistenceMapper<TaskEntity, TaskOrmEntity> {
  toPersistence(entity: TaskEntity): TaskOrmEntity {
    const record = new TaskOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.projectId = entity.projectId;
    record.milestoneId = entity.milestoneId;
    record.status = entity.status;
    record.rank = entity.rank;
    record.title = entity.title;
    record.notes = entity.notes;
    record.dueDate = entity.dueDate;
    record.dueTime = entity.dueTime;
    record.focusDate = entity.focusDate;
    record.offTodo = entity.offTodo;
    record.priority = entity.priority;
    record.completedAt = entity.completedAt;
    record.blockedReason = entity.blockedReason;
    record.blockedAt = entity.blockedAt;
    record.version = entity.version;
    record.idempotencyKey = entity.idempotencyKey;
    record.createdByUserId = entity.createdByUserId;
    record.origin = entity.origin;
    record.triagedAt = entity.triagedAt;
    return record;
  }

  toLinkRecord(task: TaskEntity, link: TaskSessionLink): TaskSessionOrmEntity {
    const record = new TaskSessionOrmEntity();
    record.organizationId = task.organizationId;
    record.taskId = task.id;
    record.sessionId = link.sessionId;
    record.origin = link.origin;
    record.linkedByUserId = link.linkedByUserId;
    return record;
  }

  /** `links` are the task's own rows, read by the id the scoped read verified. */
  toDomain(record: TaskOrmEntity, links: TaskSessionOrmEntity[] = []): TaskEntity {
    return TaskEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        projectId: record.projectId,
        milestoneId: record.milestoneId ?? null,
        status: record.status,
        rank: record.rank,
        title: record.title,
        notes: record.notes ?? '',
        dueDate: record.dueDate ?? null,
        dueTime: record.dueTime ?? null,
        focusDate: record.focusDate ?? null,
        offTodo: record.offTodo ?? false,
        priority: record.priority ?? null,
        completedAt: record.completedAt ?? null,
        blockedReason: record.blockedReason ?? null,
        blockedAt: record.blockedAt ?? null,
        version: record.version,
        idempotencyKey: record.idempotencyKey ?? null,
        createdByUserId: record.createdByUserId ?? null,
        origin: record.origin,
        triagedAt: record.triagedAt ?? null,
        sessions: [...links]
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((link) => ({
            sessionId: link.sessionId,
            origin: link.origin,
            linkedByUserId: link.linkedByUserId ?? null,
            linkedAt: link.createdAt,
          })),
      },
    });
  }

  /** What `summarizePlan` reads of a task, from a row of `SUMMARY_COLUMNS`. */
  toSummaryTask(record: SummaryRecord): PlanSummaryTask {
    return {
      id: record.id,
      projectId: record.projectId,
      milestoneId: record.milestoneId ?? null,
      status: record.status,
      title: record.title,
      dueDate: record.dueDate ?? null,
      blockedReason: record.blockedReason ?? null,
    };
  }
}
