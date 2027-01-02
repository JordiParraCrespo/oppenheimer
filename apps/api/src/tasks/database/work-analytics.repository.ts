import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrganizationId, ProjectId, SessionId, TaskStatus } from '@oppenheimer/shared';
import { Repository } from 'typeorm';
import { DONE_TASK_STATUS } from '../domain/task.entity';
import { PACE_DAYS } from '../domain/work-analytics.policy';
import { PlanEventOrmEntity } from './plan-event.orm-entity';
import {
  WORK_ANALYTICS_BATCH,
  type WorkAnalyticsReader,
  type WorkEventRow,
  type WorkMilestoneNameRow,
  type WorkOpenMilestonePage,
  type WorkOpenMilestoneRow,
  type WorkRange,
  type WorkSessionLinkRow,
  type WorkTaskRow,
} from './work-analytics.repository.port';

/** The range's first instant and the one after its last, as SQL over `$from`, `$to` and `$zone`. */
const START = (from: string, zone: string) => `(${from}::date::timestamp AT TIME ZONE ${zone})`;
const END = (to: string, zone: string) => `((${to}::date + 1)::timestamp AT TIME ZONE ${zone})`;

/**
 * The milestones of `$1` (in project `$2`, or all) that have tasks and some
 * not done, with their tasks done and in all, through `IDX_milestone_project`
 * and `IDX_task_milestone`.
 */
const PROGRESS = `progress AS (
  SELECT m.id, m.name, m."projectId", m."targetDate",
         count(t.id) FILTER (WHERE t.status = 'done')::int AS done,
         count(t.id)::int AS total
    FROM milestone m
    JOIN task t ON t."organizationId" = m."organizationId" AND t."milestoneId" = m.id
   WHERE m."organizationId" = $1 AND ($2::uuid IS NULL OR m."projectId" = $2::uuid)
   GROUP BY m.id
  HAVING count(t.id) FILTER (WHERE t.status = 'done') < count(t.id)
)`;

/** Reads `ids` a batch at a time, one statement each, however many there are. */
async function inBatches<T>(
  ids: readonly string[],
  read: (batch: string[]) => Promise<T[]>,
): Promise<T[]> {
  const out: T[] = [];
  for (let start = 0; start < ids.length; start += WORK_ANALYTICS_BATCH) {
    out.push(...(await read(ids.slice(start, start + WORK_ANALYTICS_BATCH))));
  }
  return out;
}

/**
 * The Work tab's reads. Every statement is bounded by the workspace's key
 * first. The scans of a range go through `IDX_plan_event_occurred` (or
 * `_project_occurred` for one project); the tasks followed are walked a batch
 * at a time in id order, and each batch's logs, read from their start, go
 * through `IDX_plan_event_subject_occurred`, as does each task's first
 * reschedule and first focus move after the range. Every list of ids is read
 * `WORK_ANALYTICS_BATCH` at a time. The first `focused` row is found through
 * the partial `IDX_plan_event_focused_occurred`. A session's tasks are found
 * through `IDX_task_session_session`.
 */
@Injectable()
export class WorkAnalyticsRepository implements WorkAnalyticsReader {
  constructor(
    @InjectRepository(PlanEventOrmEntity)
    private readonly events: Repository<PlanEventOrmEntity>,
  ) {}

  async followedTasks(range: WorkRange, after: string | null, limit: number): Promise<string[]> {
    // $1 workspace, $2/$3 the days as dates, $4 zone, $5 project, $6/$7 the days as text, $8 after, $9 limit.
    const rows: { id: string }[] = await this.events.query(
      `WITH touched AS (
         SELECT "subjectId" AS id FROM plan_event
          WHERE "organizationId" = $1 AND ($5::uuid IS NULL OR "projectId" = $5::uuid)
            AND "subjectType" = 'task'
            AND "occurredAt" >= ${START('$2', '$4')} AND "occurredAt" < ${END('$3', '$4')}
            AND ($8::uuid IS NULL OR "subjectId" > $8::uuid)
         UNION
         SELECT "subjectId" FROM plan_event
          WHERE "organizationId" = $1 AND ($5::uuid IS NULL OR "projectId" = $5::uuid)
            AND "subjectType" = 'task'
            AND "occurredAt" >= ${START('($2::date - 366)', '$4')} AND "occurredAt" < ${END('$3', '$4')}
            AND ($8::uuid IS NULL OR "subjectId" > $8::uuid)
            AND ((kind = 'focused' AND (payload->>'from' BETWEEN $6 AND $7 OR payload->>'to' BETWEEN $6 AND $7))
              OR (kind = 'rescheduled' AND (payload->'from'->>'dueDate' BETWEEN $6 AND $7
                                         OR payload->'to'->>'dueDate' BETWEEN $6 AND $7)))
         UNION
         SELECT id FROM task
          WHERE "organizationId" = $1 AND ($5::uuid IS NULL OR "projectId" = $5::uuid)
            AND ("focusDate" BETWEEN $2::date AND $3::date OR "dueDate" BETWEEN $2::date AND $3::date)
            AND ($8::uuid IS NULL OR id > $8::uuid)
       )
       SELECT id FROM touched ORDER BY id LIMIT $9`,
      [
        range.organizationId,
        range.from,
        range.to,
        range.timeZone,
        range.projectId,
        range.from,
        range.to,
        after,
        limit,
      ],
    );
    return rows.map((row) => row.id);
  }

  async taskEvents(range: WorkRange, ids: readonly string[]): Promise<WorkEventRow[]> {
    const rows = await inBatches(
      ids,
      (batch) =>
        this.events.query(
          // $1 workspace, $2 the ids, $3 the range's last day, $4 zone.
          `WITH logged AS (
           SELECT e.* FROM plan_event e
            WHERE e."organizationId" = $1 AND e."subjectType" = 'task'
              AND e."subjectId" = ANY($2::uuid[])
              AND e."occurredAt" < ${END('$3', '$4')}
           UNION ALL
           SELECT later.* FROM unnest($2::uuid[]) AS kept(id) CROSS JOIN LATERAL (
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
          [range.organizationId, batch, range.to, range.timeZone],
        ) as Promise<WorkEventRow[]>,
    );
    return rows.map((row) => ({ ...row, occurredAt: new Date(row.occurredAt) }));
  }

  async tasks(organizationId: OrganizationId, ids: readonly string[]): Promise<WorkTaskRow[]> {
    return inBatches(
      ids,
      (batch) =>
        this.events.query(
          `SELECT id, "projectId", "milestoneId", status,
                "dueDate"::text AS "dueDate", "focusDate"::text AS "focusDate", "offTodo"
           FROM task
          WHERE "organizationId" = $1 AND id = ANY($2::uuid[])`,
          [organizationId, batch],
        ) as Promise<(Omit<WorkTaskRow, 'status'> & { status: TaskStatus })[]>,
    );
  }

  async tasksOfSessions(
    organizationId: OrganizationId,
    sessionIds: readonly SessionId[],
  ): Promise<WorkSessionLinkRow[]> {
    return inBatches(
      sessionIds,
      (batch) =>
        this.events.query(
          `SELECT l."taskId", l."sessionId", t."milestoneId"
           FROM task_session l
           JOIN task t ON t."organizationId" = l."organizationId" AND t.id = l."taskId"
          WHERE l."organizationId" = $1 AND l."sessionId" = ANY($2::uuid[])`,
          [organizationId, batch],
        ) as Promise<WorkSessionLinkRow[]>,
    );
  }

  async blockedNow(organizationId: OrganizationId, projectId: ProjectId | null): Promise<number> {
    const [row]: { count: number }[] = await this.events.query(
      `SELECT count(*)::int AS count FROM task
        WHERE "organizationId" = $1 AND ($2::uuid IS NULL OR "projectId" = $2::uuid)
          AND status <> $3 AND "blockedReason" IS NOT NULL`,
      [organizationId, projectId, DONE_TASK_STATUS],
    );
    return row?.count ?? 0;
  }

  async milestones(
    organizationId: OrganizationId,
    ids: readonly string[],
  ): Promise<WorkMilestoneNameRow[]> {
    return inBatches(
      ids,
      (batch) =>
        this.events.query(
          `SELECT id, name, "projectId" FROM milestone
          WHERE "organizationId" = $1 AND id = ANY($2::uuid[])`,
          [organizationId, batch],
        ) as Promise<WorkMilestoneNameRow[]>,
    );
  }

  async openMilestoneCount(
    organizationId: OrganizationId,
    projectId: ProjectId | null,
  ): Promise<number> {
    const [row]: { count: number }[] = await this.events.query(
      `WITH ${PROGRESS} SELECT count(*)::int AS count FROM progress`,
      [organizationId, projectId],
    );
    return row?.count ?? 0;
  }

  async openMilestonePage(
    range: Pick<WorkRange, 'organizationId' | 'projectId' | 'to' | 'timeZone'>,
    page: number,
    limit: number,
  ): Promise<WorkOpenMilestonePage> {
    // $1 workspace, $2 project, $3 the pace's last day, $4 zone, $5 page, $6 limit, $7 the pace's days.
    const rows: (WorkOpenMilestoneRow & { all: number; page: number })[] = await this.events.query(
      `WITH ${PROGRESS},
       pace AS (
         SELECT "milestoneId" AS id, count(*)::int AS completed FROM plan_event
          WHERE "organizationId" = $1 AND ($2::uuid IS NULL OR "projectId" = $2::uuid)
            AND "subjectType" = 'task' AND kind = 'completed' AND "milestoneId" IS NOT NULL
            AND "occurredAt" >= ${START('($3::date - ($7::int - 1))', '$4')}
            AND "occurredAt" < ${END('$3', '$4')}
          GROUP BY 1
       ),
       outlook AS (
         SELECT p.*, coalesce(pace.completed, 0) AS "completedLastFourWeeks",
                -- The days left at the pace, rounded up in whole numbers as projectMilestone counts them.
                CASE WHEN pace.completed > 0
                     THEN $3::date + (((p.total - p.done) * $7::int + pace.completed - 1) / pace.completed)
                END AS projected
           FROM progress p LEFT JOIN pace ON pace.id = p.id
       ),
       ranked AS (
         SELECT o.*,
                row_number() OVER (
                  ORDER BY (o."targetDate" IS NOT NULL AND CASE
                              WHEN o.projected IS NULL THEN o."targetDate" < $3::date
                              ELSE o.projected > o."targetDate" END) DESC,
                           o."targetDate" NULLS LAST, o.name, o.id
                ) AS n,
                count(*) OVER () AS "all"
           FROM outlook o
       ),
       paged AS (
         SELECT r.*, least($5::int, greatest(1, ceil(r."all"::numeric / $6::int)))::int AS page
           FROM ranked r
       )
       SELECT id, name, "projectId", "targetDate"::text AS "targetDate", done, total,
              "completedLastFourWeeks", "all"::int AS "all", page
         FROM paged
        WHERE n > (page - 1) * $6::int AND n <= page * $6::int
        ORDER BY n`,
      [range.organizationId, range.projectId, range.to, range.timeZone, page, limit, PACE_DAYS],
    );
    return {
      rows: rows.map(({ all: _all, page: _page, ...row }) => row),
      total: rows[0]?.all ?? 0,
      page: rows[0]?.page ?? 1,
    };
  }

  async retargets(range: WorkRange): Promise<{ projectId: ProjectId; milestoneId: string }[]> {
    return this.events.query(
      `SELECT "projectId", "subjectId" AS "milestoneId" FROM plan_event
        WHERE "organizationId" = $1 AND ($5::uuid IS NULL OR "projectId" = $5::uuid)
          AND kind = 'milestone_retargeted'
          AND "occurredAt" >= ${START('$2', '$4')} AND "occurredAt" < ${END('$3', '$4')}`,
      [range.organizationId, range.from, range.to, range.timeZone, range.projectId],
    );
  }

  async focusLoggedSince(organizationId: OrganizationId, timeZone: string): Promise<string | null> {
    const [row]: { day: string | null }[] = await this.events.query(
      `SELECT to_char(min("occurredAt") AT TIME ZONE $2, 'YYYY-MM-DD') AS day
         FROM plan_event WHERE "organizationId" = $1 AND kind = 'focused'`,
      [organizationId, timeZone],
    );
    return row?.day ?? null;
  }
}
