import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { TaskStatus } from '@oppenheimer/shared';
import type { SessionCommandResult } from '../../sessions/domain/session-command.types';
import type { TaskColumnPage, TaskListPage } from '../database/task.repository.port';
import type { TaskEntity } from '../domain/task.entity';
import { encodeTaskColumnCursor, encodeTaskListCursor } from '../domain/task-column-cursor.policy';
import {
  type StartTaskSessionResponseDto,
  type TaskColumnPageResponseDto,
  type TaskListPageResponseDto,
  TaskResponseDto,
  TaskSessionLinkResponseDto,
} from './task.response.dto';

@Injectable()
export class TaskResponseMapper implements ResponseMapper<TaskEntity, TaskResponseDto> {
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

  /** A task whose work was just started, with the session it runs in. */
  toStartedResponse(
    task: TaskEntity,
    { sessionId, hints }: Pick<SessionCommandResult, 'sessionId' | 'hints'>,
  ): StartTaskSessionResponseDto {
    return { task: this.toResponse(task), sessionId, hints };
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
}
