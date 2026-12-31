import type { AccessScope } from '@oppenheimer/backend-authz';
import type { HostId, OrganizationId, ProjectId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { useTestDatabase } from '../../__tests__/integration-services';
import { wireLines } from '../../__tests__/wire-lines.spec-support';
import { SessionTurnOrmEntity } from '../../sessions/database/session-turn.orm-entity';
import { SessionUsageRepository } from '../../sessions/database/session-usage.repository';
import { PlanEventOrmEntity } from '../database/plan-event.orm-entity';
import { PlanEventRepository } from '../database/plan-event.repository';
import { PlanStatsResponseMapper } from '../dtos/plan-stats-response.mapper';
import { FindPlanStatsQuery } from '../queries/find-plan-stats/find-plan-stats.query';
import { FindPlanStatsQueryHandler } from '../queries/find-plan-stats/find-plan-stats.query-handler';

/**
 * Stats' whole response, from `session_turn."costUsd"` as Postgres stores and
 * sums it to the JSON sent. The snapshots were taken while the sum was read
 * with `Number`, so they are what a reader of `v1` gets, and a cost that stays
 * the column's decimal text inside the API still answers these bytes. What
 * breaks them: a string on the wire or in a sum, or a cost nobody reported read
 * as a reported 0. How the range is cut is `session-usage.integration.spec.ts`.
 */
describe('tasks: Stats over stored costs (integration)', () => {
  const id = <Id extends string>(n: number) =>
    testId<Id>(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
  const [organizationId, userId, hostId] = [id<OrganizationId>(1), id<UserId>(2), id<HostId>(3)];
  const projects = {
    cents: id<ProjectId>(11),
    tiny: id<ProjectId>(12),
    missing: id<ProjectId>(13),
    large: id<ProjectId>(14),
  };
  let dataSource: DataSource;
  let handler: FindPlanStatsQueryHandler;

  const scope: AccessScope = {
    userId,
    organizationId,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  };

  /** `count` ended turns of one session of `projectId`, each with these figures. */
  async function turns(
    projectId: ProjectId,
    turn: {
      endedAt: string;
      costUsd: string | null;
      model?: string;
      inputTokens?: number;
      count?: number;
    },
  ): Promise<void> {
    const [session]: { id: string }[] = await dataSource.query(
      `INSERT INTO "work_session"
         ("organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent", "state")
       VALUES ($1, $2, $3, $4, 'stats', 's-' || gen_random_uuid(), 'claude-code', 'open')
       RETURNING "id"`,
      [organizationId, projectId, userId, hostId],
    );
    await dataSource.query(
      `INSERT INTO "session_turn"
         ("organizationId", "sessionId", "seq", "origin", "drive", "state", "endedAt", "model",
          "inputTokens", "costUsd")
       SELECT $1, $2, n, 'person', 'headless', 'completed', $3, $4, $5, $6::numeric
         FROM generate_series(1, $7::int) AS n`,
      [
        organizationId,
        session?.id,
        turn.endedAt,
        turn.model ?? null,
        turn.inputTokens ?? null,
        turn.costUsd,
        turn.count ?? 1,
      ],
    );
  }

  const stats = async (projectId?: ProjectId, from = '2026-12-07', to = '2026-12-20') =>
    wireLines(
      await handler.execute(
        new FindPlanStatsQuery({
          scope,
          period: { from, to, timeZone: 'UTC', compare: true, ...(projectId && { projectId }) },
        }),
      ),
    );

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [SessionTurnOrmEntity, PlanEventOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();
    handler = new FindPlanStatsQueryHandler(
      new PlanEventRepository(dataSource.getRepository(PlanEventOrmEntity)),
      new SessionUsageRepository(dataSource.getRepository(SessionTurnOrmEntity)),
      new PlanStatsResponseMapper(),
    );

    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', 'acme')`,
      [organizationId],
    );
    await dataSource.query(
      `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
       VALUES ($1, 'ana@example.com', 'Ana', 'Ana', 'Díaz', false)`,
      [userId],
    );
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', 'print')`,
      [hostId, userId],
    );
    for (const [slug, projectId] of Object.entries(projects)) {
      await dataSource.query(
        `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, $3, $3)`,
        [projectId, organizationId, slug],
      );
    }

    const [before, first, second] = ['2026-11-30', '2026-12-08', '2026-12-15'].map(
      (day) => `${day}T10:00:00Z`,
    ) as [string, string, string];
    const model = 'claude-opus-4-5';

    // $0.815 and $0.19 are $1.005, a half cent; the week before cost $0.
    await turns(projects.cents, { endedAt: first, model, inputTokens: 10, costUsd: '0.815' });
    await turns(projects.cents, { endedAt: first, model, inputTokens: 10, costUsd: '0.19' });
    await turns(projects.cents, { endedAt: second, model, inputTokens: 10, costUsd: '1.10' });
    await turns(projects.cents, { endedAt: before, model, inputTokens: 10, costUsd: '0' });
    // The column's last digit: 4,999 of them round to 0 and 5,000 to a cent.
    await turns(projects.tiny, { endedAt: first, model, costUsd: '0.000001', count: 4_999 });
    await turns(projects.tiny, { endedAt: second, model, costUsd: '0.000001', count: 5_000 });
    // No cost reported: priced from the table, with no price, and no usage at all.
    await turns(projects.missing, { endedAt: first, model, inputTokens: 1_000, costUsd: null });
    await turns(projects.missing, { endedAt: first, inputTokens: 1_000, costUsd: null });
    await turns(projects.missing, { endedAt: second, costUsd: null });
    // The most the column holds; 9,001 of them sum to 16 digits, past a double's 15.
    await turns(projects.large, { endedAt: first, model, costUsd: '999999.999999' });
    await turns(projects.large, { endedAt: second, model, costUsd: '999999.999999', count: 9_001 });
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('answers every project together as it always has', async () => {
    expect(await stats()).toMatchInlineSnapshot(`
      "from: "2026-12-07"
      to: "2026-12-20"
      timeZone: "UTC"
      weeks: ["2026-12-07","2026-12-14"]
      current: {"tasksCompleted":0,"tasksCreated":0,"tokens":2030,"costUsd":9002000002.11,"pullRequestsMerged":null,"completedByWeek":[0,0],"createdByWeek":[0,0],"tokensByModel":[{"model":"claude-opus-4-5","byWeek":[1020,10],"total":1030},{"model":null,"byWeek":[1000,0],"total":1000}],"costByWeek":[1000001.01,9001000001.1]}
      previous: {"tasksCompleted":0,"tasksCreated":0,"tokens":10,"costUsd":0,"pullRequestsMerged":null}
      previousFrom: "2026-11-23"
      previousTo: "2026-12-06"
      projects:
        {"projectId":"00000000-0000-4000-8000-000000000011","tasksCompleted":0,"tokens":30,"costUsd":2.11,"pullRequestsMerged":null}
        {"projectId":"00000000-0000-4000-8000-000000000012","tasksCompleted":0,"tokens":0,"costUsd":0.01,"pullRequestsMerged":null}
        {"projectId":"00000000-0000-4000-8000-000000000013","tasksCompleted":0,"tokens":2000,"costUsd":0.01,"pullRequestsMerged":null}
        {"projectId":"00000000-0000-4000-8000-000000000014","tasksCompleted":0,"tokens":0,"costUsd":9001999999.99,"pullRequestsMerged":null}
      tokensMeasured: "headless""
    `);
  });

  it('rounds a half cent up, once, after the sum', async () => {
    expect(await stats(projects.cents)).toMatchInlineSnapshot(`
      "from: "2026-12-07"
      to: "2026-12-20"
      timeZone: "UTC"
      weeks: ["2026-12-07","2026-12-14"]
      current: {"tasksCompleted":0,"tasksCreated":0,"tokens":30,"costUsd":2.11,"pullRequestsMerged":null,"completedByWeek":[0,0],"createdByWeek":[0,0],"tokensByModel":[{"model":"claude-opus-4-5","byWeek":[20,10],"total":30}],"costByWeek":[1.01,1.1]}
      previous: {"tasksCompleted":0,"tasksCreated":0,"tokens":10,"costUsd":0,"pullRequestsMerged":null}
      previousFrom: "2026-11-23"
      previousTo: "2026-12-06"
      projects:
        {"projectId":"00000000-0000-4000-8000-000000000011","tasksCompleted":0,"tokens":30,"costUsd":2.11,"pullRequestsMerged":null}
      tokensMeasured: "headless""
    `);
  });

  it('counts a millionth of a dollar toward the cent its week reaches', async () => {
    expect(await stats(projects.tiny)).toMatchInlineSnapshot(`
      "from: "2026-12-07"
      to: "2026-12-20"
      timeZone: "UTC"
      weeks: ["2026-12-07","2026-12-14"]
      current: {"tasksCompleted":0,"tasksCreated":0,"tokens":0,"costUsd":0.01,"pullRequestsMerged":null,"completedByWeek":[0,0],"createdByWeek":[0,0],"tokensByModel":[{"model":"claude-opus-4-5","byWeek":[0,0],"total":0}],"costByWeek":[0,0.01]}
      previous: {"tasksCompleted":0,"tasksCreated":0,"tokens":null,"costUsd":null,"pullRequestsMerged":null}
      previousFrom: "2026-11-23"
      previousTo: "2026-12-06"
      projects:
        {"projectId":"00000000-0000-4000-8000-000000000012","tasksCompleted":0,"tokens":0,"costUsd":0.01,"pullRequestsMerged":null}
      tokensMeasured: "headless""
    `);
  });

  it('prices the turns that reported no cost, and only those the table can', async () => {
    expect(await stats(projects.missing)).toMatchInlineSnapshot(`
      "from: "2026-12-07"
      to: "2026-12-20"
      timeZone: "UTC"
      weeks: ["2026-12-07","2026-12-14"]
      current: {"tasksCompleted":0,"tasksCreated":0,"tokens":2000,"costUsd":0.01,"pullRequestsMerged":null,"completedByWeek":[0,0],"createdByWeek":[0,0],"tokensByModel":[{"model":null,"byWeek":[1000,0],"total":1000},{"model":"claude-opus-4-5","byWeek":[1000,0],"total":1000}],"costByWeek":[0.01,0]}
      previous: {"tasksCompleted":0,"tasksCreated":0,"tokens":null,"costUsd":null,"pullRequestsMerged":null}
      previousFrom: "2026-11-23"
      previousTo: "2026-12-06"
      projects:
        {"projectId":"00000000-0000-4000-8000-000000000013","tasksCompleted":0,"tokens":2000,"costUsd":0.01,"pullRequestsMerged":null}
      tokensMeasured: "headless""
    `);
  });

  it('answers null, not 0, for a period with no usage', async () => {
    expect(await stats(projects.cents, '2026-10-05', '2026-10-11')).toMatchInlineSnapshot(`
      "from: "2026-10-05"
      to: "2026-10-11"
      timeZone: "UTC"
      weeks: ["2026-10-05"]
      current: {"tasksCompleted":0,"tasksCreated":0,"tokens":null,"costUsd":null,"pullRequestsMerged":null,"completedByWeek":[0],"createdByWeek":[0],"tokensByModel":null,"costByWeek":null}
      previous: {"tasksCompleted":0,"tasksCreated":0,"tokens":null,"costUsd":null,"pullRequestsMerged":null}
      previousFrom: "2026-09-28"
      previousTo: "2026-10-04"
      projects: []
      tokensMeasured: "none""
    `);
  });
});
