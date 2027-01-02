import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { systemClock } from '@oppenheimer/backend-core';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import {
  createTaskSchema,
  type OrganizationId,
  type ProjectId,
  type SessionId,
  type TaskId,
  type UpdateMilestoneDto,
  type UpdateTaskDto,
  type UserId,
} from '@oppenheimer/shared';
import { summarizePlan, type TodoDayTask, todoReasonsOf } from '@oppenheimer/shared/plan';
import { Some } from 'oxide.ts';
import { DataSource, type Logger } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { projectLookupFake } from '../../projects/__tests__/projects-ports.spec-support';
import { ProjectEntity } from '../../projects/domain/project.entity';
import { TaskFilingResolver } from '../application/task-filing.resolver';
import { CreateTaskCommand } from '../commands/create-task/create-task.command';
import { CreateTaskCommandHandler } from '../commands/create-task/create-task.command-handler';
import { UpdateMilestoneCommand } from '../commands/update-milestone/update-milestone.command';
import { UpdateMilestoneCommandHandler } from '../commands/update-milestone/update-milestone.command-handler';
import { UpdateTaskCommand } from '../commands/update-task/update-task.command';
import { UpdateTaskCommandHandler } from '../commands/update-task/update-task.command-handler';
import { MilestoneMapper } from '../database/milestone.mapper';
import { MilestoneOrmEntity } from '../database/milestone.orm-entity';
import { MilestoneRepository } from '../database/milestone.repository';
import { PlanEventMapper } from '../database/plan-event.mapper';
import { PlanEventOrmEntity } from '../database/plan-event.orm-entity';
import { PlanEventRepository } from '../database/plan-event.repository';
import { TaskMapper } from '../database/task.mapper';
import { TaskOrmEntity } from '../database/task.orm-entity';
import { TaskRepository } from '../database/task.repository';
import type { TaskListFilter } from '../database/task.repository.port';
import { TaskSessionOrmEntity } from '../database/task-session.orm-entity';
import { TaskSessionRepository } from '../database/task-session.repository';
import { WorkAnalyticsRepository } from '../database/work-analytics.repository';
import { MilestoneEntity } from '../domain/milestone.entity';
import { type PlanActor, userActor } from '../domain/plan-change.types';
import { TaskEntity } from '../domain/task.entity';
import { todoDays, workReport } from '../domain/work-analytics.policy';

/**
 * Plan's board against a real Postgres:
 * the order a column keeps under concurrent moves, the one milestone key and what it carries,
 * the attach rule's lock, and a column read a page at a time. The schema is the migrations', so a wrong key fails here.
 */
describe('tasks: the board (integration)', () => {
  let dataSource: DataSource;
  let tasks: TaskRepository;
  let milestones: MilestoneRepository;
  let planEvents: PlanEventRepository;
  let taskSessions: TaskSessionRepository;
  let organizationId: OrganizationId;
  let userId: UserId;
  let projectId: ProjectId;
  let otherProjectId: ProjectId;
  /** The SQL statements sent while set; see `statementsOf`. */
  let recording: string[] | null = null;

  const scope = (): AccessScope => ({
    userId,
    organizationId,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  });

  beforeAll(async () => {
    const db = await useTestDatabase();

    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        TaskOrmEntity,
        MilestoneOrmEntity,
        TaskSessionOrmEntity,
        PlanEventOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
      logger: {
        logQuery: (query) => recording?.push(query),
        logQueryError: () => {},
        logQuerySlow: () => {},
        logSchemaBuild: () => {},
        logMigration: () => {},
        log: () => {},
      } satisfies Logger,
    });
    await dataSource.initialize();
    const outbox = new OutboxService(dataSource);
    const events = new PlanEventMapper();
    tasks = new TaskRepository(
      dataSource.getRepository(TaskOrmEntity),
      new TaskMapper(),
      events,
      outbox,
      systemClock,
    );
    milestones = new MilestoneRepository(
      dataSource.getRepository(MilestoneOrmEntity),
      new MilestoneMapper(),
      events,
      outbox,
      systemClock,
    );
    planEvents = new PlanEventRepository(dataSource.getRepository(PlanEventOrmEntity));
    taskSessions = new TaskSessionRepository(dataSource.getRepository(TaskSessionOrmEntity));
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = newId();
    userId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
    projectId = await insertProject('mobile');
    otherProjectId = await insertProject('atlas');
  });

  async function insertProject(slug: string): Promise<ProjectId> {
    const [row] = await dataSource.query(
      `INSERT INTO "project" ("organizationId", "name", "slug") VALUES ($1, $2, $2) RETURNING "id"`,
      [organizationId, slug],
    );
    return row.id;
  }

  async function insertSession(): Promise<SessionId> {
    const hostId = randomUUID();
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    const [row] = await dataSource.query(
      `INSERT INTO "work_session" ("organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent")
       VALUES ($1, $2, $3, $4, 'work', $5, 'claude-code') RETURNING "id"`,
      [organizationId, projectId, userId, hostId, `s-${randomUUID().slice(0, 8)}`],
    );
    return row.id;
  }

  async function add(
    title: string,
    status: TaskEntity['status'] = 'todo',
    milestoneId: string | null = null,
  ) {
    const task = TaskEntity.createNew({
      now: new Date(),
      organizationId,
      projectId,
      milestoneId,
      status,
      title,
      createdByUserId: userId,
      actor: userActor(userId),
      origin: 'person',
    });
    expect(await tasks.insert(task, { status, after: { kind: 'last' } })).toBe('placed');
    return task;
  }

  /** A fresh read, as the next request would make it, acting as `actor`. */
  async function reload(id: string, actor: PlanActor = userActor(userId)) {
    return (await tasks.findOneById(scope(), id)).unwrap().actingAs(actor);
  }

  async function eventsOf(subjectId: string) {
    return dataSource.query(
      `SELECT kind, "actorType", "actorUserId", "actorAgentId", payload
         FROM plan_event WHERE "subjectId" = $1 ORDER BY "occurredAt", kind`,
      [subjectId],
    ) as Promise<
      {
        kind: string;
        actorType: string;
        actorUserId: UserId | null;
        actorAgentId: string | null;
        payload: Record<string, unknown>;
      }[]
    >;
  }

  /** Every task the filter keeps, as one page as large as the API allows. */
  const listed = async (filter: TaskListFilter, within = scope()) =>
    (await tasks.findPage(within, filter, 200)).items;

  /** What `run` answers, and every SQL statement it sent. */
  async function statementsOf<T>(run: () => Promise<T>): Promise<{ result: T; sql: string[] }> {
    recording = [];
    try {
      const result = await run();
      return { result, sql: recording };
    } finally {
      recording = null;
    }
  }

  const column = async (status: TaskEntity['status']) =>
    (await listed({ statuses: [status] })).map((t) => t.title);

  it('keeps the order a person drops cards in, first, last and between two others', async () => {
    const a = await add('a');
    const b = await add('b');
    const c = await add('c');
    await tasks.move(c, { status: 'todo', after: { kind: 'first' } });
    expect(await column('todo')).toEqual(['c', 'a', 'b']);
    await tasks.move(c, { status: 'todo', after: { kind: 'task', taskId: a.id } });
    expect(await column('todo')).toEqual(['a', 'c', 'b']);
    await tasks.move(a, { status: 'doing', after: { kind: 'first' } });
    expect(await column('todo')).toEqual(['c', 'b']);
    expect(await column('doing')).toEqual(['a']);
    expect((await tasks.findOneById(scope(), b.id)).unwrap().rank).toBe(b.rank);
  });

  it('places both of two concurrent drops into the same gap, one after the other', async () => {
    const a = await add('a');
    await add('b');
    const x = await add('x', 'review');
    const y = await add('y', 'review');
    // Both read the same neighbours; the one that loses on UQ_task_rank reads again.
    const results = await Promise.all([
      tasks.move(x, { status: 'todo', after: { kind: 'task', taskId: a.id } }),
      tasks.move(y, { status: 'todo', after: { kind: 'task', taskId: a.id } }),
    ]);
    expect(results).toEqual(['placed', 'placed']);
    const order = await column('todo');
    expect(order[0]).toBe('a');
    expect(order.slice(1, 3).sort()).toEqual(['x', 'y']);
    expect(order[3]).toBe('b');
  });

  it('refuses a position that is no longer in the column', async () => {
    const a = await add('a');
    const b = await add('b', 'done');
    expect(await tasks.move(a, { status: 'todo', after: { kind: 'task', taskId: b.id } })).toBe(
      'stale-position',
    );
  });

  it('walks a column a page at a time in board order, with its total, past a card moved between two pages', async () => {
    const cards = [];
    for (const title of ['a', 'b', 'c', 'd', 'e']) cards.push(await add(title));
    await add('done one', 'done');

    const first = await tasks.findColumnPage(scope(), 'todo', {}, 2);
    expect(first.items.map((t) => t.title)).toEqual(['a', 'b']);
    expect(first.total).toBe(5);
    expect(first.nextRank).toBe(first.items[1]?.rank);

    // A card from the unread part moves to the top: the page already read stands for it.
    await tasks.move(await reload(cards[3]?.id ?? ''), {
      status: 'todo',
      after: { kind: 'first' },
    });
    const second = await tasks.findColumnPage(scope(), 'todo', {}, 2, first.nextRank ?? undefined);
    expect(second.items.map((t) => t.title)).toEqual(['c', 'e']);
    expect(second.nextRank).toBeNull();
    expect(second.total).toBe(5);
  });

  it('narrows a column to some projects or a milestone, total included, and shows another workspace nothing', async () => {
    const milestone = MilestoneEntity.createNew({
      now: new Date(),
      organizationId,
      projectId,
      name: 'Launch',
      startDate: null,
      targetDate: null,
      createdByUserId: userId,
      actor: userActor(userId),
    });
    await milestones.insert(milestone);
    await add('mobile');
    await add('launch', 'todo', milestone.id);
    const elsewhere = TaskEntity.createNew({
      now: new Date(),
      organizationId,
      projectId: otherProjectId,
      milestoneId: null,
      status: 'todo',
      title: 'atlas',
      createdByUserId: userId,
      actor: userActor(userId),
      origin: 'person',
    });
    await tasks.insert(elsewhere, { status: 'todo', after: { kind: 'last' } });

    const titles = async (filter: Parameters<TaskRepository['findColumnPage']>[2]) => {
      const page = await tasks.findColumnPage(scope(), 'todo', filter, 50);
      return { titles: page.items.map((t) => t.title), total: page.total };
    };
    expect(await titles({ projectIds: [otherProjectId] })).toEqual({ titles: ['atlas'], total: 1 });
    expect(await titles({ projectIds: [projectId, otherProjectId] })).toEqual({
      titles: ['mobile', 'launch', 'atlas'],
      total: 3,
    });
    expect(await titles({ milestoneId: milestone.id })).toEqual({ titles: ['launch'], total: 1 });
    const foreign = { ...scope(), organizationId: newId<OrganizationId>() };
    expect(await tasks.findColumnPage(foreign, 'todo', {}, 50)).toEqual({
      items: [],
      total: 0,
      nextRank: null,
    });
  });

  it('counts the board under its filter, overdue turning at the reader’s midnight, and adds up with the columns', async () => {
    const due = async (
      title: string,
      status: TaskEntity['status'],
      date: string | null,
      time?: string,
    ) => {
      const task = await reload((await add(title, status)).id);
      task.edit({ dueDate: date, ...(time ? { dueTime: time } : {}) }, new Date());
      expect(await tasks.saveFields(task)).toBe('saved');
    };
    await due('due yesterday', 'todo', '2026-12-18');
    await due('due today, early', 'todo', '2026-12-19', '00:30');
    await due('late, in progress', 'doing', '2026-12-01');
    await due('late, but done', 'done', '2026-12-01');
    await due('no date', 'review', null);
    const elsewhere = TaskEntity.createNew({
      now: new Date(),
      organizationId,
      projectId: otherProjectId,
      milestoneId: null,
      status: 'todo',
      title: 'late elsewhere',
      createdByUserId: userId,
      actor: userActor(userId),
      origin: 'person',
    });
    await tasks.insert(elsewhere, { status: 'todo', after: { kind: 'last' } });
    const late = await reload(elsewhere.id);
    late.edit({ dueDate: '2026-12-02' }, new Date());
    await tasks.saveFields(late);

    const mine = { projectIds: [projectId] };
    expect(await tasks.findCounts(scope(), {}, '2026-12-19')).toEqual({
      open: 5,
      doing: 1,
      done: 1,
      overdue: 3,
    });
    // Due today is not overdue, whatever its time; it is the next day.
    expect(await tasks.findCounts(scope(), mine, '2026-12-19')).toEqual({
      open: 4,
      doing: 1,
      done: 1,
      overdue: 2,
    });
    expect((await tasks.findCounts(scope(), mine, '2026-12-18')).overdue).toBe(1);
    expect((await tasks.findCounts(scope(), mine, '2026-12-20')).overdue).toBe(3);

    const counts = await tasks.findCounts(scope(), mine, '2026-12-19');
    let columns = 0;
    for (const status of ['todo', 'doing', 'review', 'done'] as const) {
      columns += (await tasks.findColumnPage(scope(), status, mine, 1)).total;
    }
    expect(columns).toBe(counts.open + counts.done);
    const foreign = { ...scope(), organizationId: newId<OrganizationId>() };
    expect(await tasks.findCounts(foreign, {}, '2026-12-19')).toEqual({
      open: 0,
      doing: 0,
      done: 0,
      overdue: 0,
    });
  });

  it('walks the list a page at a time in board order across the columns, with its total, past a card added between two pages', async () => {
    await add('a');
    await add('b');
    await add('c', 'doing');
    await add('d', 'done');
    const first = await tasks.findPage(scope(), {}, 2);
    // Board order is by status as stored, then rank: doing, done, review, todo.
    expect(first.items.map((t) => t.title)).toEqual(['c', 'd']);
    expect(first.total).toBe(4);
    expect(first.next).toEqual({ status: 'done', rank: first.items[1]?.rank });
    // A card added at the head of a column already read is not read twice, nor one ahead skipped.
    await tasks.insert(
      TaskEntity.createNew({
        now: new Date(),
        organizationId,
        projectId,
        milestoneId: null,
        status: 'doing',
        title: 'late',
        createdByUserId: userId,
        actor: userActor(userId),
        origin: 'person',
      }),
      { status: 'doing', after: { kind: 'first' } },
    );
    const second = await tasks.findPage(scope(), {}, 2, first.next ?? undefined);
    expect(second.items.map((t) => t.title)).toEqual(['a', 'b']);
    expect(second.next).toBeNull();
    expect(second.total).toBe(5);
  });

  it('narrows the list to some columns, to blocked or not, to blocked or in progress, and to the agent tasks waiting for their person', async () => {
    await add('open');
    const blocked = await reload((await add('blocked', 'doing')).id);
    blocked.block('Needs the copy', new Date());
    expect(await tasks.saveFields(blocked)).toBe('saved');
    const waiting = await add('waiting');
    const finished = await add('finished', 'done');
    await dataSource.query(
      `UPDATE task SET origin = 'agent', "triagedAt" = NULL WHERE id = ANY($1)`,
      [[waiting.id, finished.id]],
    );

    const titles = async (filter: TaskListFilter) => (await listed(filter)).map((t) => t.title);
    expect(await titles({ statuses: ['todo', 'doing'] })).toEqual(['blocked', 'open', 'waiting']);
    expect(await titles({ blocked: true })).toEqual(['blocked']);
    expect(await titles({ blocked: false, statuses: ['todo'] })).toEqual(['open', 'waiting']);
    // A done task waits for no one, triaged or not.
    expect(await titles({ awaitingTriage: true })).toEqual(['waiting']);
    expect((await tasks.findPage(scope(), { awaitingTriage: true }, 1)).total).toBe(1);
    // The rest: triaged, a person's, or done while still untriaged.
    expect(await titles({ awaitingTriage: false })).toEqual(['blocked', 'finished', 'open']);

    // A project's page: blocked in any column or in progress, each once, in one read.
    await add('working', 'doing');
    const stuck = await reload((await add('stuck')).id);
    stuck.block('Waiting on legal', new Date());
    expect(await tasks.saveFields(stuck)).toBe('saved');
    expect(await titles({ blockedOrDoing: true })).toEqual(['blocked', 'working', 'stuck']);
    expect(await titles({ blockedOrDoing: false })).toEqual(['finished', 'open', 'waiting']);
    expect(await titles({ blockedOrDoing: true, projectId: otherProjectId })).toEqual([]);
  });

  it('narrows the list to a window of due dates, both ends kept, the undated left out', async () => {
    const due = async (title: string, date: string | null) => {
      const task = await reload((await add(title)).id);
      task.edit({ dueDate: date }, new Date());
      expect(await tasks.saveFields(task)).toBe('saved');
    };
    await due('before', '2026-11-30');
    await due('first day', '2026-12-01');
    await due('inside', '2026-12-15');
    await due('last day', '2026-12-31');
    await due('after', '2027-01-01');
    await due('undated', null);

    const titles = async (filter: TaskListFilter) =>
      (await listed(filter)).map((t) => t.title).sort();
    expect(await titles({ dueFrom: '2026-12-01', dueTo: '2026-12-31' })).toEqual([
      'first day',
      'inside',
      'last day',
    ]);
    expect(await titles({ dueFrom: '2026-12-31' })).toEqual(['after', 'last day']);
    expect(await titles({ dueTo: '2026-11-30' })).toEqual(['before']);
    expect(
      (await tasks.findPage(scope(), { dueFrom: '2026-12-01', dueTo: '2026-12-31' }, 1)).total,
    ).toBe(3);
  });

  it('reads a To do day exactly as the shared model decides it, case by case, in each reader’s zone', async () => {
    // One row per rule `todoReasonsOf` draws; each view below is held to it.
    const cases: (Omit<TodoDayTask, 'completedAt'> & {
      title: string;
      completedAt: string | null;
    })[] = [
      {
        title: 'due on the 19th',
        status: 'todo',
        dueDate: '2026-12-19',
        focusDate: null,
        completedAt: null,
        offTodo: false,
      },
      {
        title: 'on the 19th',
        status: 'doing',
        dueDate: null,
        focusDate: '2026-12-19',
        completedAt: null,
        offTodo: false,
      },
      {
        title: 'on the 19th, done long before',
        status: 'done',
        dueDate: null,
        focusDate: '2026-12-19',
        completedAt: '2026-12-01T10:00:00Z',
        offTodo: false,
      },
      {
        title: 'carried',
        status: 'todo',
        dueDate: null,
        focusDate: '2026-12-10',
        completedAt: null,
        offTodo: false,
      },
      {
        title: 'carried and overdue',
        status: 'todo',
        dueDate: '2026-12-01',
        focusDate: '2026-12-10',
        completedAt: null,
        offTodo: false,
      },
      {
        title: 'overdue',
        status: 'review',
        dueDate: '2026-12-01',
        focusDate: null,
        completedAt: null,
        offTodo: false,
      },
      {
        title: 'carried, done at 23:30 UTC',
        status: 'done',
        dueDate: null,
        focusDate: '2026-12-10',
        completedAt: '2026-12-19T23:30:00Z',
        offTodo: false,
      },
      {
        title: 'carried, done long ago',
        status: 'done',
        dueDate: null,
        focusDate: '2026-12-10',
        completedAt: '2026-12-11T10:00:00Z',
        offTodo: false,
      },
      {
        title: 'overdue, done at 04:30 UTC',
        status: 'done',
        dueDate: '2026-12-01',
        focusDate: null,
        completedAt: '2026-12-20T04:30:00Z',
        offTodo: false,
      },
      {
        title: 'due the 18th, done at 16:00 UTC',
        status: 'done',
        dueDate: '2026-12-18',
        focusDate: null,
        completedAt: '2026-12-18T16:00:00Z',
        offTodo: false,
      },
      {
        title: 'later',
        status: 'todo',
        dueDate: '2026-12-25',
        focusDate: '2026-12-24',
        completedAt: null,
        offTodo: false,
      },
      {
        title: 'taken off',
        status: 'todo',
        dueDate: null,
        focusDate: '2026-12-19',
        completedAt: null,
        offTodo: true,
      },
      {
        title: 'taken off, overdue',
        status: 'todo',
        dueDate: '2026-12-01',
        focusDate: null,
        completedAt: null,
        offTodo: true,
      },
      {
        title: 'no dates',
        status: 'todo',
        dueDate: null,
        focusDate: null,
        completedAt: null,
        offTodo: false,
      },
    ];
    for (const row of cases) {
      const task = await add(row.title, row.status);
      await dataSource.query(
        `UPDATE task SET "dueDate" = $2, "focusDate" = $3, "completedAt" = $4, "offTodo" = $5 WHERE id = $1`,
        [task.id, row.dueDate, row.focusDate, row.completedAt, row.offTodo],
      );
    }

    const listedSomewhere = new Set<string>();
    for (const today of ['2026-12-19', '2026-12-20']) {
      for (const timeZone of ['Europe/Madrid', 'America/New_York', 'Asia/Tokyo']) {
        for (const day of ['2026-12-11', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-24']) {
          const on = { day, today, timeZone };
          const sql = (await listed({ todo: on })).map((t) => t.title).sort();
          const model = cases
            .filter((row) => todoReasonsOf(row, on).length > 0)
            .map((row) => row.title)
            .sort();
          expect(sql, `${day} seen on ${today} in ${timeZone}`).toEqual(model);
          for (const title of sql) listedSomewhere.add(title);
        }
      }
    }
    // The table reaches every rule: all but the tasks on no day are listed in some view.
    expect([...listedSomewhere].sort()).toEqual(
      cases
        .map((row) => row.title)
        .filter((title) => !title.startsWith('taken off') && title !== 'no dates')
        .sort(),
    );
  });

  it('counts the tasks per project and per milestone, with how many are done', async () => {
    const goal = MilestoneEntity.createNew({
      now: new Date(),
      organizationId,
      projectId,
      name: 'Beta',
      startDate: null,
      targetDate: null,
      createdByUserId: userId,
      actor: userActor(userId),
    });
    await milestones.insert(goal);
    await add('a', 'todo', goal.id);
    await add('b', 'done', goal.id);
    await add('c', 'done');
    const elsewhere = TaskEntity.createNew({
      now: new Date(),
      organizationId,
      projectId: otherProjectId,
      milestoneId: null,
      status: 'todo',
      title: 'elsewhere',
      createdByUserId: userId,
      actor: userActor(userId),
      origin: 'person',
    });
    await tasks.insert(elsewhere, { status: 'todo', after: { kind: 'last' } });

    const breakdown = await tasks.findBreakdown(scope());
    expect(breakdown.total).toBe(4);
    expect(breakdown.projects).toEqual(
      expect.arrayContaining([
        { projectId, total: 3, done: 2 },
        { projectId: otherProjectId, total: 1, done: 0 },
      ]),
    );
    expect(breakdown.projects).toHaveLength(2);
    expect(breakdown.milestones).toEqual([{ milestoneId: goal.id, total: 2, done: 1 }]);
  });

  it('lists the milestones a page at a time, oldest first, and searches their names literally', async () => {
    const names = ['50% off', '50x off', 'snake_case', 'snakeXcase', 'Café ☕', 'Ship 2.0'];
    const made: MilestoneEntity[] = [];
    for (const [index, name] of names.entries()) {
      const milestone = MilestoneEntity.createNew({
        now: new Date(),
        organizationId,
        projectId: index === names.length - 1 ? otherProjectId : projectId,
        name,
        startDate: null,
        targetDate: null,
        createdByUserId: userId,
        actor: userActor(userId),
      });
      await milestones.insert(milestone);
      made.push(milestone);
    }

    // Walked two at a time by its cursor: each once, in the order they were made.
    const walked: string[] = [];
    let page = await milestones.findPage(scope(), {}, 2);
    expect(page.total).toBe(names.length);
    walked.push(...page.items.map(({ milestone }) => milestone.id));
    while (page.next) {
      page = await milestones.findPage(scope(), {}, 2, page.next);
      walked.push(...page.items.map(({ milestone }) => milestone.id));
    }
    expect(walked).toEqual(made.map((milestone) => milestone.id));

    const named = async (filter: { q?: string; projectId?: ProjectId; projectIds?: ProjectId[] }) =>
      (await milestones.findPage(scope(), filter, 50)).items.map(({ milestone }) => milestone.name);
    // `%` and `_` are letters, not wildcards.
    expect(await named({ q: '50%' })).toEqual(['50% off']);
    expect(await named({ q: 'snake_' })).toEqual(['snake_case']);
    expect(await named({ q: '☕' })).toEqual(['Café ☕']);
    expect(await named({ q: 'CAFÉ' })).toEqual(['Café ☕']);
    expect(await named({ projectId: otherProjectId })).toEqual(['Ship 2.0']);
    expect(await named({ q: 'ship', projectId })).toEqual([]);
    expect(await named({ q: 'ship', projectIds: [projectId, otherProjectId] })).toEqual([
      'Ship 2.0',
    ]);
  });

  it('keeps a task’s milestone in its project, nulls only the milestone when the milestone goes, and moves tasks with their milestone', async () => {
    const milestone = MilestoneEntity.createNew({
      now: new Date(),
      organizationId,
      projectId,
      name: 'Ship 2.0',
      startDate: null,
      targetDate: null,
      createdByUserId: userId,
      actor: userActor(userId),
    });
    await milestones.insert(milestone);
    const task = await add('t', 'todo', milestone.id);
    await add('done one', 'done', milestone.id);
    expect((await milestones.findPage(scope(), {}, 10)).items[0].progress).toEqual({
      done: 1,
      total: 2,
    });

    // A task in another project cannot name this milestone: the composite key refuses it.
    task.actingAs(userActor(userId)).file(otherProjectId, milestone.id, new Date());
    expect(await tasks.saveFields(task)).toBe('milestone-changed');

    milestone.actingAs(userActor(userId)).edit({ projectId: otherProjectId }, new Date());
    await milestones.save(milestone);
    const moved = (await tasks.findOneById(scope(), task.id)).unwrap();
    expect(moved.projectId).toBe(otherProjectId);
    expect(moved.milestoneId).toBe(milestone.id);

    await milestones.delete(milestone);
    const kept = (await tasks.findOneById(scope(), task.id)).unwrap();
    expect(kept.milestoneId).toBeNull();
    expect(kept.projectId).toBe(otherProjectId);
  });

  it('moves a task to the top of In progress when a session is attached, unless it moved after the click', async () => {
    await add('already doing', 'doing');
    const task = await add('t');
    const sessionId = await insertSession();
    const link = {
      sessionId,
      origin: 'started' as const,
      linkedByUserId: userId,
      linkedAt: new Date(),
    };
    expect(await tasks.attach(task, link, 'todo')).toBe('attached');
    const started = (await tasks.findOneById(scope(), task.id)).unwrap();
    expect(started.status).toBe('doing');
    expect(started.sessions.map((s) => s.sessionId)).toEqual([sessionId]);
    expect(await column('doing')).toEqual(['t', 'already doing']);

    // Dragged to In review after the click: the link lands, the drag wins.
    const dragged = await add('dragged');
    const clicked = await reload(dragged.id);
    await tasks.move(await reload(dragged.id), { status: 'review', after: { kind: 'first' } });
    await tasks.attach(clicked, { ...link, sessionId: await insertSession() }, 'todo');
    expect((await tasks.findOneById(scope(), dragged.id)).unwrap().status).toBe('review');

    // Linking the same session twice links it once.
    await tasks.attach(started.actingAs(userActor(userId)), link, 'doing');
    expect((await tasks.findOneById(scope(), task.id)).unwrap().sessions).toHaveLength(1);
  });

  it('refuses a session of another workspace, and finds the tasks a session is on', async () => {
    const task = await add('t');
    const outsider = newId<SessionId>();
    expect(
      await tasks.attach(
        task,
        { sessionId: outsider, origin: 'linked', linkedByUserId: userId, linkedAt: new Date() },
        'todo',
      ),
    ).toBe('session-not-found');

    const sessionId = await insertSession();
    await tasks.attach(
      await reload(task.id),
      { sessionId, origin: 'linked', linkedByUserId: userId, linkedAt: new Date() },
      'todo',
    );
    expect((await listed({ sessionId })).map((t) => t.id)).toEqual([task.id]);
    await tasks.detach(task, sessionId);
    expect(await listed({ sessionId })).toEqual([]);
  });

  it('shows another workspace nothing', async () => {
    const task = await add('t');
    const foreign = { ...scope(), organizationId: newId<OrganizationId>() };
    expect((await tasks.findOneById(foreign, task.id)).isNone()).toBe(true);
    expect(await listed({}, foreign)).toEqual([]);
    expect(await tasks.findBreakdown(foreign)).toEqual({ total: 0, projects: [], milestones: [] });
  });

  it('logs each change worth logging once, with who made it, and nothing for a reorder or a notes edit', async () => {
    const agent: PlanActor = { type: 'agent', userId, agentId: randomUUID() };
    const a = await add('a');
    await add('b');
    // A reorder within the column and a notes edit write no event.
    await tasks.move(await reload(a.id), { status: 'todo', after: { kind: 'last' } });
    const notes = await reload(a.id);
    notes.edit({ notes: 'more detail' }, new Date());
    await tasks.saveFields(notes);
    expect((await eventsOf(a.id)).map((e) => e.kind)).toEqual(['created']);

    const changed = await reload(a.id, agent);
    changed.edit({ dueDate: '2026-11-02' }, new Date());
    changed.file(otherProjectId, null, new Date());
    changed.block('Waiting on the keystore fix', new Date());
    expect(await tasks.saveFields(changed)).toBe('saved');
    await tasks.move(await reload(a.id, agent), { status: 'doing', after: { kind: 'first' } });
    await tasks.move(await reload(a.id), { status: 'done', after: { kind: 'first' } });

    const events = await eventsOf(a.id);
    // One write logs its changes together; the writes come in the order they were made.
    expect(
      events
        .map((e) => e.kind)
        .slice(1, 4)
        .sort(),
    ).toEqual(['blocked', 'reassigned', 'rescheduled']);
    expect(events.map((e) => e.kind)).toHaveLength(6);
    expect([events[0].kind, events[4].kind, events[5].kind]).toEqual([
      'created',
      'status_changed',
      'completed',
    ]);
    expect(events.find((e) => e.kind === 'blocked')).toMatchObject({
      actorType: 'agent',
      actorUserId: userId,
      actorAgentId: agent.type === 'agent' ? agent.agentId : null,
      payload: { reason: 'Waiting on the keystore fix' },
    });
    expect(events.find((e) => e.kind === 'completed')?.actorType).toBe('user');
    // Done unblocks it.
    expect((await reload(a.id)).blockedReason).toBeNull();
  });

  it('keeps a focus date apart from the due date, clears it with null, and logs each move of it', async () => {
    const a = await add('a');
    const due = await reload(a.id);
    due.edit({ dueDate: '2026-11-20' }, new Date());
    await tasks.saveFields(due);

    const planned = await reload(a.id);
    planned.edit({ focusDate: '2026-11-09' }, new Date());
    expect(await tasks.saveFields(planned)).toBe('saved');
    expect(await reload(a.id)).toMatchObject({ focusDate: '2026-11-09', dueDate: '2026-11-20' });

    const dropped = await reload(a.id);
    dropped.edit({ focusDate: null }, new Date());
    await tasks.saveFields(dropped);
    expect(await reload(a.id)).toMatchObject({ focusDate: null, dueDate: '2026-11-20' });

    const same = await reload(a.id);
    same.edit({ focusDate: null, title: 'a, renamed' }, new Date());
    await tasks.saveFields(same);
    // Each move of the TODO day is logged, so a past day's To do can be rebuilt; an edit that keeps it logs none.
    expect((await eventsOf(a.id)).map((e) => [e.kind, e.payload])).toEqual([
      ['created', {}],
      ['rescheduled', expect.anything()],
      ['focused', { from: null, to: '2026-11-09', wasOffTodo: false, offTodo: false }],
      ['focused', { from: '2026-11-09', to: null, wasOffTodo: false, offTodo: false }],
    ]);
  });

  it('reads back the To do of a past day from the log after the task moved to another day', async () => {
    const a = await add('a');
    const planned = await reload(a.id);
    planned.edit({ focusDate: '2026-11-09' }, new Date());
    await tasks.saveFields(planned);
    const moved = await reload(a.id);
    moved.edit({ focusDate: '2026-11-12' }, new Date());
    await tasks.saveFields(moved);
    await dataSource.query(
      `UPDATE plan_event SET "occurredAt" = CASE
         WHEN kind = 'created' THEN timestamptz '2026-11-08 09:00:00+00'
         WHEN payload->>'to' = '2026-11-09' THEN timestamptz '2026-11-08 10:00:00+00'
         ELSE timestamptz '2026-11-10 10:00:00+00' END
       WHERE "subjectId" = $1`,
      [a.id],
    );
    const reader = new WorkAnalyticsRepository(dataSource.getRepository(PlanEventOrmEntity));
    const range = {
      organizationId,
      projectId: null,
      from: '2026-11-09',
      to: '2026-11-12',
      timeZone: 'Europe/Madrid',
    };
    const followed = await reader.followedTasks(range, null, 10);
    expect(followed).toEqual([a.id]);
    const rows = await reader.taskEvents(range, followed);
    const log = rows.map((row) => ({ ...row, at: row.occurredAt.getTime() }));
    const days = todoDays(
      new Map([[a.id, log]]),
      new Map((await reader.tasks(organizationId, [a.id])).map((task) => [task.id, task])),
      ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12'],
      await reader.focusLoggedSince(organizationId, 'Europe/Madrid'),
      null,
    );
    expect(days.map((day) => day.planned)).toEqual([1, 0, 0, 1]);
  });

  // The Work tab attributes a measured session through every task it is on, with the milestone each is on now.
  it('finds the tasks of the sessions measured, with their milestones, and none for another workspace', async () => {
    const milestone = MilestoneEntity.createNew({
      now: new Date(),
      organizationId,
      projectId,
      name: 'Beta',
      startDate: null,
      targetDate: null,
      createdByUserId: userId,
      actor: userActor(userId),
    });
    await milestones.insert(milestone);
    const onMilestone = await add('on the milestone', 'todo', milestone.id);
    const loose = await add('loose');
    const sessionId = await insertSession();
    const link = {
      sessionId,
      origin: 'started' as const,
      linkedByUserId: userId,
      linkedAt: new Date(),
    };
    await tasks.attach(onMilestone, link, 'todo');
    await tasks.attach(loose, link, 'todo');

    const reader = new WorkAnalyticsRepository(dataSource.getRepository(PlanEventOrmEntity));
    expect(await reader.tasksOfSessions(organizationId, [sessionId, newId()])).toEqual(
      expect.arrayContaining([
        { taskId: onMilestone.id, sessionId, milestoneId: milestone.id },
        { taskId: loose.id, sessionId, milestoneId: null },
      ]),
    );
    expect(await reader.tasksOfSessions(organizationId, [sessionId])).toHaveLength(2);
    expect(await reader.tasksOfSessions(newId(), [sessionId])).toEqual([]);
  });

  // Reading only up to the range's end left a field changed after it to today's row: a completion due on the 6th read as on time once moved to the 8th.
  it('reads the due date a task had in a past range from a reschedule after it, for on time and To do', async () => {
    // Created due on the 6th, which logs no reschedule: only the later one says what it was.
    const a = TaskEntity.createNew({
      now: new Date(),
      organizationId,
      projectId,
      milestoneId: null,
      status: 'todo',
      title: 'a',
      dueDate: '2026-12-06',
      createdByUserId: userId,
      actor: userActor(userId),
      origin: 'person',
    });
    await tasks.insert(a, { status: 'todo', after: { kind: 'last' } });
    await tasks.move(await reload(a.id), { status: 'done', after: { kind: 'first' } });
    const later = await reload(a.id);
    later.edit({ dueDate: '2026-12-08' }, new Date());
    await tasks.saveFields(later);
    await dataSource.query(
      `UPDATE plan_event SET "occurredAt" = CASE
         WHEN kind = 'created' THEN timestamptz '2026-12-01 09:00:00+00'
         WHEN kind = 'completed' THEN timestamptz '2026-12-07 10:00:00+00'
         ELSE timestamptz '2026-12-08 10:00:00+00' END
       WHERE "subjectId" = $1`,
      [a.id],
    );
    const reader = new WorkAnalyticsRepository(dataSource.getRepository(PlanEventOrmEntity));
    const range = {
      organizationId,
      projectId: null,
      from: '2026-12-01',
      to: '2026-12-07',
      timeZone: 'UTC',
    };
    const rows = await reader.taskEvents(range, await reader.followedTasks(range, null, 10));
    const log = rows.map((row) => ({ ...row, at: row.occurredAt.getTime() }));
    const [task] = await reader.tasks(organizationId, [a.id]);
    const report = workReport({
      ...range,
      days: [
        '2026-12-01',
        '2026-12-02',
        '2026-12-03',
        '2026-12-04',
        '2026-12-05',
        '2026-12-06',
        '2026-12-07',
      ],
      weeks: ['2026-11-30', '2026-12-07'],
      events: new Map([[a.id, log]]),
      tasks: new Map(task ? [[a.id, task]] : []),
      retargets: [],
      milestones: [],
      sessions: new Map(),
      sessionLinks: [],
      measuredFrom: '2026-12-01',
      blockedNow: 0,
    });
    expect(report.onTime).toEqual({ onTime: 0, withDueDate: 1 });
    // And it was on the 6th's To do, due that day, not on the 8th's it was moved to after.
    expect(report.todo.find((day) => day.day === '2026-12-06')?.planned).toBe(1);
    // The later change helps read the range; it is not activity in it.
    expect(report.completed).toBe(1);
    expect(report.projects.map((row) => row.slipped)).toEqual([0]);
  });

  it('keeps a priority without moving the task in its column, clears it with null, and refuses a level it does not know', async () => {
    const a = await add('a');
    const b = await add('b');
    const before = (await reload(b.id)).rank;

    const urgent = await reload(b.id);
    urgent.edit({ priority: 'urgent' }, new Date());
    expect(await tasks.saveFields(urgent)).toBe('saved');
    expect(await reload(b.id)).toMatchObject({ priority: 'urgent', rank: before });
    expect((await reload(a.id)).priority).toBeNull();

    const cleared = await reload(b.id);
    cleared.edit({ priority: null }, new Date());
    await tasks.saveFields(cleared);
    expect((await reload(b.id)).priority).toBeNull();

    await expect(
      dataSource.query(`UPDATE task SET priority = 'critical' WHERE id = $1`, [b.id]),
    ).rejects.toThrow(/CHK_task_priority/);
  });

  it('keeps a task an agent made waiting until its person takes it up, by a session or a dismissal', async () => {
    const agent: PlanActor = { type: 'agent', userId, agentId: randomUUID() };
    const make = async (title: string) => {
      const task = TaskEntity.createNew({
        now: new Date(),
        organizationId,
        projectId,
        milestoneId: null,
        status: 'todo',
        title,
        createdByUserId: userId,
        actor: agent,
        origin: 'agent',
      });
      expect(await tasks.insert(task, { status: 'todo', after: { kind: 'last' } })).toBe('placed');
      return task;
    };
    const fromAgent = await make('from an agent');
    const read = await reload(fromAgent.id);
    expect([read.origin, read.triagedAt]).toEqual(['agent', null]);

    // A session the agent itself links leaves it waiting; one the person links takes it up.
    const sessionId = await insertSession();
    const link = {
      sessionId,
      origin: 'linked' as const,
      linkedByUserId: userId,
      linkedAt: new Date(),
    };
    const byAgent = await reload(fromAgent.id, agent);
    byAgent.triage('agent', new Date());
    await tasks.attach(byAgent, link, 'todo');
    expect((await reload(fromAgent.id)).triagedAt).toBeNull();
    const byPerson = await reload(fromAgent.id);
    byPerson.triage('person', new Date());
    await tasks.attach(byPerson, { ...link, sessionId: await insertSession() }, 'doing');
    expect((await reload(fromAgent.id)).triagedAt).toBeInstanceOf(Date);

    // A dismissal writes only that; an edit of a copy read before it does not land over it.
    const dismissed = await make('dismissed');
    const stale = await reload(dismissed.id);
    const dismissing = await reload(dismissed.id);
    dismissing.triage('person', new Date());
    await tasks.saveTriage(dismissing);
    stale.edit({ title: 'renamed after' }, new Date());
    expect(await tasks.saveFields(stale)).toBe('version-conflict');
    const after = await reload(dismissed.id);
    expect([after.title, after.triagedAt]).toEqual(['dismissed', expect.any(Date)]);

    // The database refuses a person's task that waits.
    await expect(
      dataSource.query(`UPDATE task SET "triagedAt" = NULL WHERE id = $1`, [
        (await add('a person’s')).id,
      ]),
    ).rejects.toThrow(/CHK_task_triage/);
  });

  it('keeps a completion when the task is reopened, and when it is deleted', async () => {
    const a = await add('a', 'done');
    await tasks.move(await reload(a.id), { status: 'todo', after: { kind: 'first' } });
    expect(await tasks.delete(await reload(a.id))).toBe('saved');
    const kinds = (await eventsOf(a.id)).map((e) => e.kind);
    expect(kinds.slice(0, 2).sort()).toEqual(['completed', 'created']);
    expect(kinds.slice(2)).toEqual(['reopened', 'deleted']);
  });

  it('refuses a write that names a version someone else has since moved on, and changes nothing', async () => {
    const a = await add('a');
    const agentRead = await reload(a.id, { type: 'agent', userId, agentId: randomUUID() });
    expect(agentRead.version).toBe(1);

    // The person edits from the console without naming a version: it lands and bumps it.
    const person = await reload(a.id);
    person.edit({ title: 'renamed by a person' }, new Date());
    expect(await tasks.saveFields(person)).toBe('saved');
    expect((await reload(a.id)).version).toBe(2);

    // The agent's write, made on what it read before, is refused.
    agentRead.expectVersion(agentRead.version).edit({ title: 'renamed by an agent' }, new Date());
    expect(await tasks.saveFields(agentRead)).toBe('version-conflict');
    const after = await reload(a.id);
    expect(after.title).toBe('renamed by a person');
    expect(after.version).toBe(2);

    // A move and a delete are versioned the same way.
    const stale = (await reload(a.id)).expectVersion(1);
    expect(await tasks.move(stale, { status: 'doing', after: { kind: 'first' } })).toBe(
      'version-conflict',
    );
    expect(await tasks.delete((await reload(a.id)).expectVersion(1))).toBe('version-conflict');
    expect(await tasks.delete((await reload(a.id)).expectVersion(2))).toBe('saved');
  });

  describe('two edits at once', () => {
    /** `repository`, with `rival` landing right after its first read: the other request won the race. */
    function overtaken<
      R extends { findOneById: TaskRepository['findOneById'] | MilestoneRepository['findOneById'] },
    >(repository: R, rival: () => Promise<unknown>): R {
      let pending: typeof rival | null = rival;
      return new Proxy(repository, {
        get(target, key) {
          const member = Reflect.get(target, key);
          if (typeof member !== 'function') return member;
          if (key !== 'findOneById') return member.bind(target);
          return async (...args: unknown[]) => {
            const read = await Reflect.apply(member, target, args);
            const now = pending;
            pending = null;
            await now?.();
            return read;
          };
        },
      });
    }

    const filing = (read = milestones) =>
      new TaskFilingResolver(
        projectLookupFake({
          findOneById: async (_scope, id) =>
            Some(
              ProjectEntity.createNew({
                id,
                organizationId,
                name: 'Mobile',
                slug: 'mobile',
                repositories: [],
              }),
            ),
        }),
        read,
      );
    const editTask = (
      taskId: TaskId,
      changes: UpdateTaskDto,
      repository = tasks,
      readMilestones = milestones,
    ) =>
      new UpdateTaskCommandHandler(repository, filing(readMilestones), systemClock).execute(
        new UpdateTaskCommand({
          scope: scope(),
          actor: userActor(userId),
          origin: 'person',
          taskId,
          changes,
        }),
      );
    const editMilestone = (
      milestoneId: string,
      changes: UpdateMilestoneDto,
      repository = milestones,
    ) =>
      new UpdateMilestoneCommandHandler(repository, filing(), systemClock).execute(
        new UpdateMilestoneCommand({
          scope: scope(),
          actor: userActor(userId),
          milestoneId,
          changes,
        }),
      );
    async function addMilestone(dates: { startDate?: string; targetDate?: string } = {}) {
      const milestone = MilestoneEntity.createNew({
        now: new Date(),
        organizationId,
        projectId,
        name: 'Beta',
        startDate: dates.startDate ?? null,
        targetDate: dates.targetDate ?? null,
        createdByUserId: userId,
        actor: userActor(userId),
      });
      expect(await milestones.insert(milestone)).toBe('inserted');
      return milestone;
    }

    // Regression: the milestone read a moment before was no longer in that
    // project when the task was written, and the refused write answered a 500.
    it('files a task into a milestone moved at that moment, in the project it moved to', async () => {
      const { id } = await add('a');
      const milestone = await addMilestone();
      const moving = overtaken(milestones, () =>
        editMilestone(milestone.id, { projectId: otherProjectId }),
      );
      await editTask(id, { milestoneId: milestone.id }, tasks, moving);
      expect(await reload(id)).toMatchObject({
        milestoneId: milestone.id,
        projectId: otherProjectId,
      });
    });

    // Naming the version read guards the task, which nobody else wrote here.
    it('files a task at the version the person named when only its milestone moved', async () => {
      const { id } = await add('a');
      const milestone = await addMilestone();
      const moving = overtaken(milestones, () =>
        editMilestone(milestone.id, { projectId: otherProjectId }),
      );
      await editTask(id, { milestoneId: milestone.id, expectedVersion: 1 }, tasks, moving);
      expect(await reload(id)).toMatchObject({
        milestoneId: milestone.id,
        projectId: otherProjectId,
      });
    });

    it('answers no such milestone when it is deleted as a task is filed or made in it', async () => {
      const { id } = await add('a');
      const into = [
        (milestoneId: string, read: MilestoneRepository) =>
          editTask(id, { milestoneId }, tasks, read),
        (milestoneId: string, read: MilestoneRepository) =>
          new CreateTaskCommandHandler(tasks, filing(read), systemClock).execute(
            new CreateTaskCommand({
              scope: scope(),
              userId,
              actor: userActor(userId),
              origin: 'person',
              idempotencyKey: null,
              input: createTaskSchema.parse({ title: 'b', milestoneId }),
            }),
          ),
      ];
      for (const file of into) {
        const milestone = await addMilestone();
        const going = overtaken(milestones, () => milestones.delete(milestone));
        await expect(file(milestone.id, going)).rejects.toMatchObject({ code: 'TASKS_002' });
      }
      expect((await reload(id)).milestoneId).toBeNull();
    });

    it('keeps a task’s rename and the priority set from the same copy', async () => {
      const { id } = await add('a');
      const rename = () => editTask(id, { title: 'renamed' });
      await editTask(id, { priority: 'high' }, overtaken(tasks, rename));
      const after = await reload(id);
      expect([after.title, after.priority, after.version]).toEqual(['renamed', 'high', 3]);
    });

    it('logs a reschedule from the day the other edit left, not the one first read', async () => {
      const { id } = await add('a');
      await editTask(
        id,
        { dueDate: '2026-12-10' },
        overtaken(tasks, () => editTask(id, { dueDate: '2026-12-05', dueTime: '09:00' })),
      );
      const moves = (await eventsOf(id)).filter((event) => event.kind === 'rescheduled');
      expect(moves.map((event) => event.payload.from)).toEqual([
        { dueDate: null, dueTime: null },
        { dueDate: '2026-12-05', dueTime: '09:00' },
      ]);
    });

    it('refuses a due time once the other edit cleared the date, as it would one after the other', async () => {
      const { id } = await add('a');
      await editTask(id, { dueDate: '2026-12-10' });
      await expect(
        editTask(
          id,
          { dueTime: '09:00' },
          overtaken(tasks, () => editTask(id, { dueDate: null })),
        ),
      ).rejects.toMatchObject({ code: 'GENERIC.ARGUMENT_INVALID' });
      expect((await reload(id)).dueDate).toBeNull();
    });

    // What breaks this: the milestone's move leaves the task's version alone, so
    // an edit held to the version only logs the project it left, and that
    // project's followers are woken instead of the new one's.
    it('edits and logs a task in the project its milestone just moved it to', async () => {
      const milestone = await addMilestone();
      const { id } = await add('a', 'todo', milestone.id);
      await editTask(
        id,
        { title: 'renamed', blockedReason: 'Waiting on legal' },
        overtaken(tasks, () => editMilestone(milestone.id, { projectId: otherProjectId })),
      );
      expect(
        await dataSource.query(
          `SELECT "projectId" FROM plan_event WHERE "subjectId" = $1 AND kind = 'blocked'`,
          [id],
        ),
      ).toEqual([{ projectId: otherProjectId }]);
      const after = await reload(id);
      expect([after.title, after.projectId, after.milestoneId]).toEqual([
        'renamed',
        otherProjectId,
        milestone.id,
      ]);
    });

    it('keeps a task blocked while it is dragged to another column', async () => {
      const { id } = await add('a');
      const dragged = await reload(id);
      await editTask(id, { blockedReason: 'Waiting on legal' });
      expect(await tasks.move(dragged, { status: 'doing', after: { kind: 'first' } })).toBe(
        'placed',
      );
      const after = await reload(id);
      expect([after.status, after.blockedReason]).toEqual(['doing', 'Waiting on legal']);
    });

    it('refuses a write that named its version instead of applying it to what the other left', async () => {
      const { id } = await add('a');
      await expect(
        editTask(
          id,
          { priority: 'high', expectedVersion: 1 },
          overtaken(tasks, () => editTask(id, { title: 'renamed' })),
        ),
      ).rejects.toMatchObject({ code: 'TASKS_008' });
      const after = await reload(id);
      expect([after.title, after.priority]).toEqual(['renamed', null]);
    });

    it('keeps a milestone’s rename and the date set from the same copy', async () => {
      const { id } = await addMilestone();
      const rename = () => editMilestone(id, { name: 'Public beta' });
      await editMilestone(id, { targetDate: '2026-12-10' }, overtaken(milestones, rename));
      const after = (await milestones.findOneById(scope(), id)).unwrap();
      expect([after.name, after.targetDate]).toEqual(['Public beta', '2026-12-10']);
    });

    it('refuses a milestone’s end once the other edit moved its start past it', async () => {
      const { id } = await addMilestone({ startDate: '2026-12-01', targetDate: '2026-12-20' });
      await expect(
        editMilestone(
          id,
          { targetDate: '2026-12-05' },
          overtaken(milestones, () => editMilestone(id, { startDate: '2026-12-10' })),
        ),
      ).rejects.toMatchObject({ code: 'GENERIC.ARGUMENT_INVALID' });
    });
  });

  it('makes one task for a create retried with the same idempotency key', async () => {
    const create = () =>
      TaskEntity.createNew({
        now: new Date(),
        organizationId,
        projectId,
        milestoneId: null,
        status: 'todo',
        title: 'from an agent',
        createdByUserId: userId,
        actor: userActor(userId),
        origin: 'person',
        idempotencyKey: 'tool-call-1',
      });
    const first = create();
    expect(await tasks.insert(first, { status: 'todo', after: { kind: 'last' } })).toBe('placed');
    expect(await tasks.insert(create(), { status: 'todo', after: { kind: 'last' } })).toEqual({
      existingId: first.id,
    });
    expect(await column('todo')).toEqual(['from an agent']);
  });

  it('logs a milestone’s changes, and versions its writes', async () => {
    const milestone = MilestoneEntity.createNew({
      now: new Date(),
      organizationId,
      projectId,
      name: 'Beta',
      startDate: null,
      targetDate: null,
      createdByUserId: userId,
      actor: userActor(userId),
    });
    expect(await milestones.insert(milestone)).toBe('inserted');
    const read = async () =>
      (await milestones.findOneById(scope(), milestone.id)).unwrap().actingAs(userActor(userId));
    const edited = await read();
    edited.edit(
      {
        name: 'Public beta',
        startDate: '2026-11-02',
        targetDate: '2026-12-01',
        projectId: otherProjectId,
      },
      new Date(),
    );
    expect(await milestones.save(edited)).toBe('saved');
    const saved = await read();
    expect([saved.startDate, saved.targetDate]).toEqual(['2026-11-02', '2026-12-01']);
    expect(await milestones.save((await read()).expectVersion(1))).toBe('version-conflict');
    expect(await milestones.delete((await read()).expectVersion(2))).toBe('saved');
    expect((await eventsOf(milestone.id)).map((e) => e.kind).sort()).toEqual([
      'milestone_created',
      'milestone_deleted',
      'milestone_moved',
      'milestone_renamed',
      'milestone_retargeted',
    ]);
  });

  it('refuses a milestone that ends before it starts, in the table as in the aggregate', async () => {
    const milestone = MilestoneEntity.createNew({
      now: new Date(),
      organizationId,
      projectId,
      name: 'Backwards',
      startDate: '2026-11-02',
      targetDate: '2026-11-02',
      createdByUserId: userId,
      actor: userActor(userId),
    });
    await milestones.insert(milestone);
    const read = (await milestones.findOneById(scope(), milestone.id)).unwrap();
    expect(() =>
      read.actingAs(userActor(userId)).edit({ targetDate: '2026-11-01' }, new Date()),
    ).toThrow(expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }));
    await expect(
      dataSource.query(`UPDATE milestone SET "targetDate" = '2026-11-01' WHERE id = $1`, [
        milestone.id,
      ]),
    ).rejects.toThrow(/CHK_milestone_dates/);
  });

  it('counts tasks created and completed per week in the viewer’s zone, past a deletion', async () => {
    const a = await add('a');
    await tasks.move(await reload(a.id), { status: 'done', after: { kind: 'first' } });
    await tasks.delete(await reload(a.id));
    // Sunday 23:30 in UTC, the night summer time ends, is already Monday in Madrid.
    await dataSource.query(
      `UPDATE plan_event SET "occurredAt" = '2026-10-25 23:30:00+00' WHERE "subjectId" = $1 AND kind = 'completed'`,
      [a.id],
    );
    await dataSource.query(
      `UPDATE plan_event SET "occurredAt" = '2026-10-20 10:00:00+00' WHERE "subjectId" = $1 AND kind = 'created'`,
      [a.id],
    );
    const counts = await planEvents.weeklyTaskCounts({
      organizationId,
      from: '2026-10-19',
      to: '2026-11-01',
      timeZone: 'Europe/Madrid',
    });
    expect(counts.sort((x, y) => x.kind.localeCompare(y.kind))).toEqual([
      { weekStart: '2026-10-26', projectId, kind: 'completed', count: 1 },
      { weekStart: '2026-10-19', projectId, kind: 'created', count: 1 },
    ]);
    expect(
      await planEvents.weeklyTaskCounts({
        organizationId,
        from: '2026-10-19',
        to: '2026-11-01',
        timeZone: 'UTC',
      }),
    ).toContainEqual({ weekStart: '2026-10-19', projectId, kind: 'completed', count: 1 });
  });

  it('erases a workspace’s events with the workspace', async () => {
    const a = await add('a');
    // Erasure deletes the workspace's projects (their tasks go with them), then the workspace.
    await dataSource.query(`DELETE FROM "project" WHERE "organizationId" = $1`, [organizationId]);
    expect((await eventsOf(a.id)).map((e) => e.kind)).toEqual(['created']);
    await dataSource.query(`DELETE FROM "organization" WHERE id = $1`, [organizationId]);
    expect(await eventsOf(a.id)).toEqual([]);
  });

  it('stages one change event per write, carrying its workspace', async () => {
    const a = await add('a');
    const changed = await reload(a.id);
    changed.edit({ title: 'x', dueDate: '2026-11-02' }, new Date());
    changed.block('waiting', new Date());
    await tasks.saveFields(changed);
    await tasks.delete(await reload(a.id));
    const rows: { payload: { organizationId: OrganizationId; change: string } }[] =
      await dataSource.query(
        `SELECT payload FROM outbox_message WHERE "eventName" = 'TaskChangedDomainEvent' AND "aggregateId" = $1 ORDER BY "createdAt"`,
        [a.id],
      );
    expect(rows.map((row) => row.payload.change)).toEqual(['created', 'updated', 'deleted']);
    expect(rows.every((row) => row.payload.organizationId === organizationId)).toBe(true);
  });

  // Analytics rolls a session's figures up into every task that holds it, and
  // a workspace reads only its own links.
  it('names the tasks that hold each session, and none for another workspace', async () => {
    const first = await add('first');
    const second = await add('second');
    const shared = await insertSession();
    const alone = await insertSession();
    const link = (sessionId: SessionId) => ({
      sessionId,
      origin: 'started' as const,
      linkedByUserId: userId,
      linkedAt: new Date(),
    });
    await tasks.attach(first, link(shared), 'todo');
    await tasks.attach(second, link(shared), 'todo');

    const held = await taskSessions.tasksOfSessions(organizationId, [shared, alone]);
    expect(held.map(({ taskId, title, sessionId }) => ({ taskId, title, sessionId }))).toEqual(
      expect.arrayContaining([
        { taskId: first.id, title: 'first', sessionId: shared },
        { taskId: second.id, title: 'second', sessionId: shared },
      ]),
    );
    expect(held).toHaveLength(2);
    await expect(taskSessions.tasksOfSessions(newId(), [shared])).resolves.toEqual([]);
  });

  // The links are read by ("organizationId", "taskId"), grouped per workspace:
  // a group keyed to the wrong workspace, or a read across workspaces that
  // kept only one group, drops a task's sessions here.
  it('reads each task’s own sessions on the list, the column and the detail, in one workspace and across workspaces', async () => {
    const link = (sessionId: SessionId) => ({
      sessionId,
      origin: 'started' as const,
      linkedByUserId: userId,
      linkedAt: new Date(),
    });
    const busy = await add('busy');
    const idle = await add('idle');
    const first = await insertSession();
    const second = await insertSession();
    await tasks.attach(busy, link(first), 'todo');
    await tasks.attach(await reload(busy.id), link(second), 'doing');
    const home = { organizationId, projectId, scope: scope() };

    // A second workspace with a linked task of its own.
    organizationId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Globex', $2)`,
      [organizationId, `globex-${organizationId.slice(0, 8)}`],
    );
    projectId = await insertProject('beacon');
    const elsewhere = await add('elsewhere');
    const theirs = await insertSession();
    await tasks.attach(elsewhere, link(theirs), 'todo');
    const away = { organizationId, projectId };

    const sessionsOf = (read: TaskEntity[]) =>
      Object.fromEntries(read.map((task) => [task.title, task.sessions.map((s) => s.sessionId)]));
    const mine = { busy: [first, second], idle: [] };

    expect(sessionsOf(await listed({ projectId: home.projectId }, home.scope))).toEqual(mine);
    expect(sessionsOf((await tasks.findColumnPage(home.scope, 'doing', {}, 50)).items)).toEqual({
      busy: [first, second],
    });
    expect((await tasks.findOneById(home.scope, busy.id)).unwrap().sessions).toHaveLength(2);
    expect((await tasks.findOneById(home.scope, idle.id)).unwrap().sessions).toEqual([]);
    expect((await tasks.findOneById(home.scope, elsewhere.id)).isNone()).toBe(true);

    const everywhere: AccessScope = { ...home.scope, organizationId: null, bypass: true };
    const across = await tasks.findColumnPage(
      everywhere,
      'doing',
      { projectIds: [home.projectId, away.projectId] },
      50,
    );
    expect(sessionsOf(across.items)).toEqual({ busy: [first, second], elsewhere: [theirs] });
    expect((await tasks.findOneById(everywhere, elsewhere.id)).unwrap().sessions).toHaveLength(1);
  });
  it('reads the plan summary’s tasks in one statement, without their sessions, as the full read gives them', async () => {
    const goal = MilestoneEntity.createNew({
      now: new Date(),
      organizationId,
      projectId,
      name: 'Beta',
      startDate: null,
      targetDate: '2026-12-20',
      createdByUserId: userId,
      actor: userActor(userId),
    });
    await milestones.insert(goal);
    await add('in the milestone', 'done', goal.id);
    const doing = await add('started', 'todo', goal.id);
    await tasks.attach(
      doing,
      {
        sessionId: await insertSession(),
        origin: 'started',
        linkedByUserId: userId,
        linkedAt: new Date(),
      },
      'todo',
    );
    const blocked = await add('waiting', 'review');
    blocked.block('Which logo?', new Date());
    blocked.edit({ dueDate: '2026-12-01' }, new Date());
    await tasks.saveFields(blocked);
    const late = await add('late');
    late.edit({ dueDate: '2026-12-02' }, new Date());
    await tasks.saveFields(late);
    await add('unassigned and done', 'done');
    const archived = TaskEntity.createNew({
      now: new Date(),
      organizationId,
      projectId: otherProjectId,
      milestoneId: null,
      status: 'todo',
      title: 'in an archived project',
      createdByUserId: userId,
      actor: userActor(userId),
      origin: 'person',
    });
    await tasks.insert(archived, { status: 'todo', after: { kind: 'last' } });
    await dataSource.query(`UPDATE project SET "archivedAt" = now() WHERE id = $1`, [
      otherProjectId,
    ]);
    const home = { organizationId, scope: scope() };

    // Another workspace's task, which no read of this one may count.
    organizationId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Globex', $2)`,
      [organizationId, `globex-${organizationId.slice(0, 8)}`],
    );
    projectId = await insertProject('beacon');
    await add('theirs');
    const empty: AccessScope = { ...home.scope, organizationId: newId() };

    const asSummary = (read: TaskEntity[]) =>
      read.map(({ id, projectId, milestoneId, status, title, dueDate, blockedReason }) => ({
        id,
        projectId,
        milestoneId,
        status,
        title,
        dueDate,
        blockedReason,
      }));
    const today = '2026-12-10';
    for (const filter of [{}, { projectId: otherProjectId }]) {
      const full = asSummary(await listed(filter, home.scope));
      const { result, sql } = await statementsOf(() => tasks.findSummaryTasks(home.scope, filter));
      expect(result).toEqual(full);
      expect(sql).toHaveLength(1);
      expect(sql[0]).not.toContain('task_session');
      expect(summarizePlan(result, [], today)).toEqual(summarizePlan(full, [], today));
    }
    const everything = await tasks.findSummaryTasks(home.scope, {});
    expect(everything.map((task) => task.title)).toEqual([
      'started',
      'in the milestone',
      'unassigned and done',
      'waiting',
      'late',
      'in an archived project',
    ]);
    expect(everything.find((task) => task.title === 'waiting')).toMatchObject({
      milestoneId: null,
      blockedReason: 'Which logo?',
      dueDate: '2026-12-01',
    });
    expect(await tasks.findSummaryTasks(empty, {})).toEqual([]);
  });
});
