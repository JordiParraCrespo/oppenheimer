import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrganizationId, SessionId } from '@oppenheimer/shared';
import type { Repository } from 'typeorm';
import { type TaskOfSessionRow, TaskSessionMapper } from './task-session.mapper';
import { TaskSessionOrmEntity } from './task-session.orm-entity';
import type { TaskOfSession, TaskSessionReader } from './task-session.repository.port';

/**
 * Which tasks hold a set of sessions, in one statement served by
 * `IDX_task_session_session`; the task's row is joined on its composite key, so
 * a link never reaches another workspace's task.
 */
@Injectable()
export class TaskSessionRepository implements TaskSessionReader {
  constructor(
    @InjectRepository(TaskSessionOrmEntity)
    private readonly links: Repository<TaskSessionOrmEntity>,
  ) {}

  async tasksOfSessions(
    organizationId: OrganizationId,
    sessionIds: readonly SessionId[],
  ): Promise<TaskOfSession[]> {
    if (sessionIds.length === 0) return [];
    const rows: TaskOfSessionRow[] = await this.links.query(
      `SELECT l."taskId" AS "taskId", t."title" AS "title", l."sessionId" AS "sessionId"
         FROM "task_session" l
         JOIN "task" t ON t."organizationId" = l."organizationId" AND t."id" = l."taskId"
        WHERE l."organizationId" = $1 AND l."sessionId" = ANY($2::uuid[])
        ORDER BY l."taskId", l."sessionId"`,
      [organizationId, [...sessionIds]],
    );
    return rows.map((row) => TaskSessionMapper.toTaskOfSession(row));
  }
}
