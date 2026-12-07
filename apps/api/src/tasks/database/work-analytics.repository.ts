import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TaskStatus } from '@oppenheimer/shared';
import { Repository } from 'typeorm';
import { PlanEventOrmEntity } from './plan-event.orm-entity';
import type {
  WorkAnalyticsReader,
  WorkEventRow,
  WorkMilestoneRow,
  WorkRange,
  WorkSessionLinkRow,
  WorkTaskRow,
} from './work-analytics.repository.port';

/** The range's first instant and the one after its last, as SQL over `$from`, `$to` and `$zone`. */
const START = (from: string, zone: string) => `(${from}::date::timestamp AT TIME ZONE ${zone})`;
const END = (to: string, zone: string) => `((${to}::date + 1)::timestamp AT TIME ZONE ${zone})`;

/**
 * The Work tab's reads. Every statement is bounded by the workspace's key
 * first. The scans of a range go through `IDX_plan_event_occurred` (or
 * `_project_occurred` for one project); the tasks followed are capped before
 * their logs are read, and each log, read from its start, goes through
 * `IDX_plan_event_subject_occurred`, as does each task's first reschedule and
 * first focus move after the range. The first `focused` row is found through
 * the partial `IDX_plan_event_focused_occurred`. A session's tasks are found
 * through `IDX_task_session_session`.
 */
@Injectable()
export class WorkAnalyticsRepository implements WorkAnalyticsReader {
  constructor(
    @InjectRepository(PlanEventOrmEntity)
    private readonly events: Repository<PlanEventOrmEntity>,
  ) {}

  async taskEvents(
    range: WorkRange,
    limit: number,
  ): Promise<{ rows: WorkEventRow[]; followed: number }> {
    // $1 workspace, $2/$3 the days as dates, $4 zone, $5 project, $6 limit, $7/$8 the days as text.
    const followed = `
      WITH touched AS (
        SELECT "subjectId" AS id, 0 AS rank FROM plan_event
         WHERE "organizationId" = $1 AND ($5::uuid IS NULL OR "projectId" = $5::uuid)
           AND "subjectType" = 'task'
           AND "occurredAt" >= ${START('$2', '$4')} AND "occurredAt" < ${END('$3', '$4')}
        UNION ALL
        SELECT "subjectId", 1 FROM plan_event
         WHERE "organizationId" = $1 AND ($5::uuid IS NULL OR "projectId" = $5::uuid)
           AND "subjectType" = 'task'
           AND "occurredAt" >= ${START('($2::date - 366)', '$4')} AND "occurredAt" < ${END('$3', '$4')}
           AND ((kind = 'focused' AND (payload->>'from' BETWEEN $7 AND $8 OR payload->>'to' BETWEEN $7 AND $8))
             OR (kind = 'rescheduled' AND (payload->'from'->>'dueDate' BETWEEN $7 AND $8
                                        OR payload->'to'->>'dueDate' BETWEEN $7 AND $8)))
        UNION ALL
        SELECT id, 1 FROM task
         WHERE "organizationId" = $1 AND ($5::uuid IS NULL OR "projectId" = $5::uuid)
           AND ("focusDate" BETWEEN $2::date AND $3::date OR "dueDate" BETWEEN $2::date AND $3::date)
      ),
      followed AS (SELECT id, min(rank) AS rank FROM touched GROUP BY id)`;
    const params = [
      range.organizationId,
      range.from,
      range.to,
      range.timeZone,
      range.projectId,
      limit,
      range.from,
      range.to,
    ];
    const [rows, counted] = await Promise.all([
      this.events.query(
        `${followed},
         kept AS (SELECT id FROM followed ORDER BY rank, id LIMIT $6),
         logged AS (
           SELECT e.* FROM plan_event e
             JOIN kept ON kept.id = e."subjectId"
            WHERE e."organizationId" = $1 AND e."subjectType" = 'task'
              AND e."occurredAt" < ${END('$3', '$4')}
           UNION ALL
           SELECT later.* FROM kept CROSS JOIN LATERAL (
             (SELECT * FROM plan_event e
               WHERE e."organizationId" = $1 AND e."subjectId" = kept.id AND e."subjectType" = 'task'
                 AND e.kind = 'rescheduled' AND e."occurredAt" >= ${END('$3', '$4')}
               ORDER BY e."occurredAt", e.id LIMIT 1)
             UNION ALL
             (SELECT * FROM plan_event e
               WHERE e."organizationId" = $1 AND e."subjectId" = kept.id AND e."subjectType" = 'task'
                 AND e.kind = 'focused' AND e."occurredAt" >= ${END('$3', '$4')}
               ORDER BY e."occurredAt", e.id LIMIT 1)
           ) later
         )
         SELECT "subjectId" AS "taskId", kind, "projectId", "milestoneId", "actorType",
                payload, "occurredAt",
                to_char("occurredAt" AT TIME ZONE $4, 'YYYY-MM-DD') AS day
           FROM logged
          ORDER BY "subjectId", "occurredAt", id`,
        params,
      ) as Promise<WorkEventRow[]>,
      this.events.query(
        `${followed} SELECT count(*)::int AS count FROM followed WHERE $6::int IS NOT NULL`,
        params,
      ) as Promise<{ count: number }[]>,
    ]);
    return {
      rows: rows.map((row) => ({ ...row, occurredAt: new Date(row.occurredAt) })),
      followed: counted[0]?.count ?? 0,
    };
  }

  async tasks(organizationId: string, ids: readonly string[]): Promise<WorkTaskRow[]> {
    if (ids.length === 0) return [];
    const rows: (Omit<WorkTaskRow, 'status'> & { status: TaskStatus })[] = await this.events.query(
      `SELECT id, "projectId", "milestoneId", status,
              "dueDate"::text AS "dueDate", "focusDate"::text AS "focusDate", "offTodo"
         FROM task
        WHERE "organizationId" = $1 AND id = ANY($2::uuid[])`,
      [organizationId, [...ids]],
    );
    return rows;
  }

  async tasksOfSessions(
    organizationId: string,
    sessionIds: readonly string[],
  ): Promise<WorkSessionLinkRow[]> {
    if (sessionIds.length === 0) return [];
    return this.events.query(
      `SELECT l."taskId", l."sessionId", t."milestoneId"
         FROM task_session l
         JOIN task t ON t."organizationId" = l."organizationId" AND t.id = l."taskId"
        WHERE l."organizationId" = $1 AND l."sessionId" = ANY($2::uuid[])`,
      [organizationId, [...sessionIds]],
    );
  }

  async blockedNow(organizationId: string, projectId: string | null): Promise<number> {
    const [row]: { count: number }[] = await this.events.query(
      `SELECT count(*)::int AS count FROM task
        WHERE "organizationId" = $1 AND ($2::uuid IS NULL OR "projectId" = $2::uuid)
          AND status <> 'done' AND "blockedReason" IS NOT NULL`,
      [organizationId, projectId],
    );
    return row?.count ?? 0;
  }

  async milestones(
    organizationId: string,
    projectId: string | null,
    limit: number,
  ): Promise<WorkMilestoneRow[]> {
    return this.events.query(
      `SELECT m.id, m.name, m."projectId", m."targetDate"::text AS "targetDate",
              count(t.id) FILTER (WHERE t.status = 'done')::int AS done,
              count(t.id)::int AS total
         FROM milestone m
         LEFT JOIN task t ON t."organizationId" = m."organizationId" AND t."milestoneId" = m.id
        WHERE m."organizationId" = $1 AND ($2::uuid IS NULL OR m."projectId" = $2::uuid)
        GROUP BY m.id
        ORDER BY m."targetDate" NULLS LAST, m.id
        LIMIT $3`,
      [organizationId, projectId, limit],
    );
  }

  async completedPerMilestone(range: WorkRange): Promise<Map<string, number>> {
    const rows: { milestoneId: string; count: number }[] = await this.events.query(
      `SELECT "milestoneId", count(*)::int AS count FROM plan_event
        WHERE "organizationId" = $1 AND ($5::uuid IS NULL OR "projectId" = $5::uuid)
          AND "subjectType" = 'task' AND kind = 'completed' AND "milestoneId" IS NOT NULL
          AND "occurredAt" >= ${START('$2', '$4')} AND "occurredAt" < ${END('$3', '$4')}
        GROUP BY 1`,
      [range.organizationId, range.from, range.to, range.timeZone, range.projectId],
    );
    return new Map(rows.map((row) => [row.milestoneId, row.count]));
  }

  async retargets(range: WorkRange): Promise<{ projectId: string; milestoneId: string }[]> {
    return this.events.query(
      `SELECT "projectId", "subjectId" AS "milestoneId" FROM plan_event
        WHERE "organizationId" = $1 AND ($5::uuid IS NULL OR "projectId" = $5::uuid)
          AND kind = 'milestone_retargeted'
          AND "occurredAt" >= ${START('$2', '$4')} AND "occurredAt" < ${END('$3', '$4')}`,
      [range.organizationId, range.from, range.to, range.timeZone, range.projectId],
    );
  }

  async focusLoggedSince(organizationId: string, timeZone: string): Promise<string | null> {
    const [row]: { day: string | null }[] = await this.events.query(
      `SELECT to_char(min("occurredAt") AT TIME ZONE $2, 'YYYY-MM-DD') AS day
         FROM plan_event WHERE "organizationId" = $1 AND kind = 'focused'`,
      [organizationId, timeZone],
    );
    return row?.day ?? null;
  }
}
