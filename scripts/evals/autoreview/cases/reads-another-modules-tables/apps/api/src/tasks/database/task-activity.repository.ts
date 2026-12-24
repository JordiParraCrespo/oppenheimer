import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { DataSource } from 'typeorm';
import type { TaskActivity, TaskActivityRepositoryPort } from './task-activity.repository.port';

/** What is happening on a task now, for its card: the newest session and its host. */
@Injectable()
export class TaskActivityRepository implements TaskActivityRepositoryPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async newestOf(scope: AccessScope, taskId: string): Promise<TaskActivity | null> {
    const [row]: TaskActivity[] = await this.dataSource.query(
      `SELECT s.id AS "sessionId",
              h.name AS "hostName",
              CASE
                WHEN s."closedAt" IS NOT NULL THEN 'closed'
                WHEN h."lastSeenAt" < now() - interval '90 seconds' THEN 'offline'
                WHEN t."endedAt" IS NULL THEN 'working'
                ELSE 'idle'
              END AS status
         FROM task_session ts
         JOIN work_session s ON s.id = ts."sessionId"
         JOIN host h ON h.id = s."hostId"
         LEFT JOIN session_turn t ON t."sessionId" = s.id
        WHERE ts."taskId" = $1 AND s."organizationId" = $2
        ORDER BY s."createdAt" DESC, t."startedAt" DESC
        LIMIT 1`,
      [taskId, scope.organizationId],
    );
    return row ?? null;
  }
}
