import { Injectable } from '@nestjs/common';
import type { Mapper } from '@oppenheimer/backend-ddd';
import type { ListTasksQueryDto, TaskStatus } from '@oppenheimer/shared';
import type { PlanSummaryTask } from '@oppenheimer/shared/plan';
import { TaskOrmEntity } from './database/task.orm-entity';
import type { TaskColumnPage, TaskListFilter, TaskListPage } from './database/task.repository.port';
import { TaskSessionOrmEntity } from './database/task-session.orm-entity';
import { TaskEntity, type TaskSessionLink } from './domain/task.entity';
import { encodeTaskColumnCursor, encodeTaskListCursor } from './domain/task-column-cursor.policy';
import {
  type TaskColumnPageResponseDto,
  type TaskListPageResponseDto,
  TaskResponseDto,
  TaskSessionLinkResponseDto,
} from './dtos/task.response.dto';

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
export class TaskMapper implements Mapper<TaskEntity, TaskOrmEntity, TaskResponseDto> {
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

  toResponse(entity: TaskEntity): TaskResponseDto {
    const dto = new TaskResponseDto();
    dto.id = entity.id;
    dto.projectId = entity.projectId;
    dto.milestoneId = entity.milestoneId;
    dto.status = entity.status;
    dto.rank = entity.rank;
    dto.title = entity.title;
    dto.notes = entity.notes;
    dto.dueDate = entity.dueDate;
    dto.dueTime = entity.dueTime;
    dto.focusDate = entity.focusDate;
    dto.offTodo = entity.offTodo;
    dto.priority = entity.priority;
    dto.completedAt = entity.completedAt?.toISOString() ?? null;
    dto.blockedReason = entity.blockedReason;
    dto.blockedAt = entity.blockedAt?.toISOString() ?? null;
    dto.version = entity.version;
    dto.origin = entity.origin;
    dto.triagedAt = entity.triagedAt?.toISOString() ?? null;
    dto.sessions = entity.sessions.map((link) => {
      const item = new TaskSessionLinkResponseDto();
      item.sessionId = link.sessionId;
      item.origin = link.origin;
      item.linkedAt = link.linkedAt.toISOString();
      return item;
    });
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  /** One page of a column, with the cursor for the next issued for that column. */
  toColumnPageResponse(
    page: TaskColumnPage,
    status: TaskStatus,
    limit: number,
  ): TaskColumnPageResponseDto {
    return {
      data: page.items.map((task) => this.toResponse(task)),
      meta: {
        total: page.total,
        limit,
        nextCursor: page.nextRank ? encodeTaskColumnCursor(status, page.nextRank) : null,
      },
    };
  }

  /** `GET /tasks`'s narrowing as the repository reads it: a TODO day only with its reader's day and zone. */
  toListFilter(query: Omit<ListTasksQueryDto, 'limit' | 'cursor'>): TaskListFilter {
    const { status, todoDay, today, timeZone, ...narrowed } = query;
    const todo = todoDay && today && timeZone ? { day: todoDay, today, timeZone } : undefined;
    return { ...narrowed, statuses: status, todo };
  }

  toListPageResponse(page: TaskListPage, limit: number): TaskListPageResponseDto {
    return {
      data: page.items.map((task) => this.toResponse(task)),
      meta: {
        total: page.total,
        limit,
        nextCursor: page.next ? encodeTaskListCursor(page.next) : null,
      },
    };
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
