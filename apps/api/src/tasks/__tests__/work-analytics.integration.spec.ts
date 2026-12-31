import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, ProjectId, TaskId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { sessionAnalyticsReaderFake } from '../../sessions/__tests__/sessions-ports.spec-support';
import { WorkTaskLogResolver } from '../application/work-task-log.resolver';
import { PlanEventOrmEntity } from '../database/plan-event.orm-entity';
import { WorkAnalyticsRepository } from '../database/work-analytics.repository';
import { WORK_ANALYTICS_BATCH } from '../database/work-analytics.repository.port';
import { WorkAnalyticsResponseMapper } from '../dtos/work-analytics-response.mapper';
import { FindWorkAnalyticsQuery } from '../queries/find-work-analytics/find-work-analytics.query';
import { FindWorkAnalyticsQueryHandler } from '../queries/find-work-analytics/find-work-analytics.query-handler';
import { FindWorkMilestonesQuery } from '../queries/find-work-milestones/find-work-milestones.query';
import { FindWorkMilestonesQueryHandler } from '../queries/find-work-milestones/find-work-milestones.query-handler';

/**
 * Analytics' Work tab against a real Postgres, past its old caps: every task
 * the range touches is followed, however many batches that takes, and the
 * open milestones are a page at a time, ordered and cut in SQL.
 */
describe('tasks: the Work tab past one read (integration)', () => {
  let dataSource: DataSource;
  let reader: WorkAnalyticsRepository;
  let organizationId: OrganizationId;
  let userId: UserId;
  let projectId: ProjectId;

  const scope = (): AccessScope => ({
    userId,
    organizationId,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  });
  // The Work tab's own reads are the subject; no session was measured.
  const sessions = sessionAnalyticsReaderFake({
    attentionByDay: async () => [],
    tokensByHour: async () => [],
  });

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [PlanEventOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();
    reader = new WorkAnalyticsRepository(dataSource.getRepository(PlanEventOrmEntity));
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function workspace(): Promise<{ organizationId: OrganizationId; projectId: ProjectId }> {
    const org = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [org, `acme-${org.slice(0, 8)}`],
    );
    const [project] = await dataSource.query(
      `INSERT INTO "project" ("organizationId", "name", "slug") VALUES ($1, 'mobile', 'mobile') RETURNING "id"`,
      [org],
    );
    return { organizationId: org, projectId: project.id };
  }

  beforeEach(async () => {
    ({ organizationId, projectId } = await workspace());
    userId = newId();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
  });

  /**
   * `count` tasks in the project, each with `done` of them done, on `milestoneId`
   * if given; returns their ids.
   */
  async function seedTasks(
    count: number,
    { done = 0, milestoneId = null }: { done?: number; milestoneId?: string | null } = {},
  ): Promise<TaskId[]> {
    const rows: { id: TaskId }[] = await dataSource.query(
      `INSERT INTO task ("organizationId", "projectId", "milestoneId", status, rank, title, "triagedAt")
       SELECT $1, $2, $3, CASE WHEN i <= $5 THEN 'done' ELSE 'todo' END,
              'r-' || gen_random_uuid(), 'task ' || i, now()
         FROM generate_series(1, $4::int) AS i
       RETURNING id`,
      [organizationId, projectId, milestoneId, count, done],
    );
    return rows.map((row) => row.id);
  }

  /** One `kind` event of each task at `at`, filed where the task is. */
  async function logEach(
    taskIds: readonly TaskId[],
    kind: 'created' | 'completed',
    at: string,
    milestoneId: string | null = null,
  ): Promise<void> {
    await dataSource.query(
      `INSERT INTO plan_event ("organizationId", "subjectType", "subjectId", "projectId", "milestoneId",
                               kind, "actorType", "actorUserId", payload, "occurredAt")
       SELECT $1, 'task', id, $2, $3, $4::varchar, 'user', $5,
              CASE WHEN $4::varchar = 'completed' THEN '{"from":"todo","to":"done"}'::jsonb ELSE '{}'::jsonb END,
              $6::timestamptz
         FROM unnest($7::uuid[]) AS id`,
      [organizationId, projectId, milestoneId, kind, userId, at, [...taskIds]],
    );
  }

  // Past 2,000 tasks the read followed only the first ones and every figure on the tab was short; a walk that stopped after one batch would count only 1,000.
  it('counts every task completed in the range, over more than two batches and past the old cap of 2,000', async () => {
    const count = WORK_ANALYTICS_BATCH * 2 + 1;
    const ids = await seedTasks(count, { done: count });
    await logEach(ids, 'created', '2026-12-01T09:00:00Z');
    await logEach(ids, 'completed', '2026-12-02T09:00:00Z');

    const handler = new FindWorkAnalyticsQueryHandler(
      reader,
      sessions,
      new WorkTaskLogResolver(reader),
      new WorkAnalyticsResponseMapper(),
    );
    const response = await handler.execute(
      new FindWorkAnalyticsQuery({
        scope: scope(),
        range: { from: '2026-12-01', to: '2026-12-07', timeZone: 'UTC' },
      }),
    );

    expect(response.tiles.completed).toBe(count);
    expect(response.tiles.created).toBe(count);
    expect(response.completedByPersonByDay[1]).toBe(count);
    expect(response.tiles.cycleTime.count).toBe(count);
    expect(response.projects.map((row) => [row.id, row.completed])).toEqual([[projectId, count]]);
    expect(response).not.toHaveProperty('truncated');
  });

  // Past 20 open milestones the panel said "and n more" and the rest could not be reached; past 500 they were silently left out.
  it('walks the open milestones a page at a time, late first, each once, with their total', async () => {
    const to = '2026-12-07';
    // Remaining 3 of 4 in each; the pace is the completions in the four weeks to `to`.
    const groups = [
      { size: 5, targetDate: '2026-11-01', pace: 0, late: true }, // passed, no pace
      // 84 days to go at 1 in 4 weeks: late, though its target is after the next group's.
      { size: 4, targetDate: '2027-02-01', pace: 1, late: true },
      { size: 6, targetDate: '2027-01-10', pace: 6, late: false }, // 14 days to go
      { size: 8, targetDate: null, pace: 2, late: false },
    ];
    const expected: { id: string; name: string; targetDate: string | null; late: boolean }[] = [];
    let n = 0;
    for (const group of groups) {
      for (let i = 0; i < group.size; i += 1) {
        n += 1;
        // Names out of insertion order, so the page's order is by name, not by when it was made.
        const name = `m-${String((n * 7) % 23).padStart(2, '0')}`;
        const id = await insertMilestone(name, group.targetDate);
        const done = await seedTasks(4, { done: 1, milestoneId: id });
        for (let p = 0; p < group.pace; p += 1) {
          await logEach([done[0] as TaskId], 'completed', '2026-12-01T09:00:00Z', id);
        }
        expected.push({ id, name, targetDate: group.targetDate, late: group.late });
      }
    }
    // None of these is open: all done, no tasks, or another workspace's.
    await seedTasks(2, { done: 2, milestoneId: await insertMilestone('all done', null) });
    await insertMilestone('empty', null);
    const mine = { organizationId, projectId };
    ({ organizationId, projectId } = await workspace());
    await seedTasks(2, { milestoneId: await insertMilestone('elsewhere', null) });
    ({ organizationId, projectId } = mine);

    expected.sort(
      (a, b) =>
        Number(b.late) - Number(a.late) ||
        (a.targetDate ?? '9999-12-31').localeCompare(b.targetDate ?? '9999-12-31') ||
        a.name.localeCompare(b.name),
    );

    const handler = new FindWorkMilestonesQueryHandler(reader, new WorkAnalyticsResponseMapper());
    const page = (number: number) =>
      handler.execute(
        new FindWorkMilestonesQuery({
          scope: scope(),
          request: { from: '2026-12-01', to, timeZone: 'UTC', page: number, limit: 10 },
        }),
      );
    const pages = [await page(1), await page(2), await page(3)];
    expect(pages.map((answer) => answer.meta)).toEqual([
      { total: 23, page: 1, limit: 10, totalPages: 3 },
      { total: 23, page: 2, limit: 10, totalPages: 3 },
      { total: 23, page: 3, limit: 10, totalPages: 3 },
    ]);
    const walked = pages.flatMap((answer) => answer.data);
    expect(walked.map((row) => [row.milestoneId, row.late])).toEqual(
      expected.map((row) => [row.id, row.late]),
    );
    expect(new Set(walked.map((row) => row.milestoneId)).size).toBe(23);
    expect(walked.every((row) => row.done === 1 && row.total === 4)).toBe(true);
    expect(walked.find((row) => row.targetDate === '2027-01-10')).toMatchObject({
      projectedDate: '2026-12-21',
      pacePerWeek: 1.5,
    });
    expect(walked.find((row) => row.targetDate === '2027-02-01')).toMatchObject({
      projectedDate: '2027-03-01',
      late: true,
    });

    // A page past the end, as an address kept from a busier week asks, answers the last one.
    const past = await page(9);
    expect(past.meta.page).toBe(3);
    expect(past.data.map((row) => row.milestoneId)).toEqual(
      pages[2]?.data.map((row) => row.milestoneId),
    );
    // And the tab says how many there are, for its empty state.
    expect(await reader.openMilestoneCount(organizationId, null)).toBe(23);
  });

  // What breaks this: a count that skips the status, so a task finished while blocked is waited on for good.
  it('counts as blocked the tasks that wait on a person, and not one already done', async () => {
    const [done, waiting] = await seedTasks(3, { done: 1 });
    await dataSource.query(
      `UPDATE task SET "blockedReason" = 'Waiting for the keys', "blockedAt" = now() WHERE id = ANY($1)`,
      [[done, waiting]],
    );
    expect(await reader.blockedNow(organizationId, null)).toBe(1);
    expect(await reader.blockedNow(organizationId, projectId)).toBe(1);
  });

  async function insertMilestone(name: string, targetDate: string | null): Promise<string> {
    const [row] = await dataSource.query(
      `INSERT INTO milestone ("organizationId", "projectId", name, "targetDate") VALUES ($1, $2, $3, $4) RETURNING id`,
      [organizationId, projectId, name, targetDate],
    );
    return row.id;
  }
});
