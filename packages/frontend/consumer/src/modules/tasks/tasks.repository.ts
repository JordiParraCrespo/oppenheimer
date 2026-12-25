import {
  heyApiSdk,
  type MilestoneResponseDto,
  type PlanStatsResponseDto,
  type PlanStatsTotalsDto,
  type TaskBreakdownResponseDto,
  type TaskResponseDto,
  type WorkAnalyticsResponseDto,
  type WorkDurationDto,
  type WorkMilestonesResponseDto,
  type WorkRowDto,
} from '@oppenheimer/api-client';
import {
  AppError,
  callApi,
  searchQueryOf,
  type WalkedPage,
  walkPages,
} from '@oppenheimer/frontend-core/kernel';
import { PAGINATION } from '@oppenheimer/shared/constants';
import {
  MILESTONES_QUERY_MAX,
  TASK_LIST_PAGE_MAX,
  TASK_WALK_PAGES_MAX,
  type TaskStatus,
} from '@oppenheimer/shared/schemas/task';
import { injectable } from 'inversify';
import type { CreateSessionInput, StartCloudSessionInput } from '../sessions/session.entity';
import {
  toCreateSessionRequest,
  toStartCloudSessionRequest,
} from '../sessions/sessions.repository';
import type { BoardCounts, BoardFilter, TaskColumnPage } from './board';
import type { PlanStats, PlanStatsQuery, PlanStatsTotals } from './plan-stats';
import {
  MilestoneEntity,
  type MilestoneInput,
  type MilestoneListFilter,
  type MilestonePage,
  type MilestoneWalk,
  moveBodyOf,
  type TaskEntity as Task,
  TaskEntity,
  type TaskFilter,
  type TaskInput,
  type TaskMove,
} from './task.entity';
import type { TaskBreakdown, TaskListPage, TaskTally, TaskWalk } from './task-list';
import { TasksErrors } from './tasks.errors';
import type {
  WorkAnalytics,
  WorkAnalyticsQuery,
  WorkDuration,
  WorkMilestonePage,
  WorkMilestonesQuery,
  WorkRow,
} from './work-analytics';

/** A period's totals, with what was not measured as `null` whether the API left it out or sent it. */
function toTotals(data: PlanStatsTotalsDto): PlanStatsTotals {
  const { tasksCompleted, tasksCreated, tokens, costUsd } = data;
  return { tasksCompleted, tasksCreated, tokens: tokens ?? null, costUsd: costUsd ?? null };
}

function toPlanStats(data: PlanStatsResponseDto): PlanStats {
  const { current, previous } = data;
  return {
    weeks: data.weeks,
    current: {
      ...toTotals(current),
      completedByWeek: current.completedByWeek,
      createdByWeek: current.createdByWeek,
      tokensByModel:
        current.tokensByModel?.map((row) => ({ ...row, model: row.model ?? null })) ?? null,
      costByWeek: current.costByWeek ?? null,
    },
    previous: previous ? toTotals(previous) : null,
    tokensMeasured: data.tokensMeasured,
  };
}

function toTask(data: TaskResponseDto): Task {
  return new TaskEntity({
    id: data.id,
    projectId: data.projectId,
    milestoneId: data.milestoneId ?? null,
    status: data.status,
    rank: data.rank,
    title: data.title,
    notes: data.notes,
    dueDate: data.dueDate ?? null,
    dueTime: data.dueTime ?? null,
    completedAt: data.completedAt ? new Date(data.completedAt) : null,
    sessions: data.sessions.map((link) => ({
      sessionId: link.sessionId,
      origin: link.origin,
      linkedAt: new Date(link.linkedAt),
    })),
    createdAt: new Date(data.createdAt),
    updatedAt: new Date(data.updatedAt),
    blockedReason: data.blockedReason ?? null,
    version: data.version,
    focusDate: data.focusDate ?? null,
    origin: data.origin,
    triagedAt: data.triagedAt ? new Date(data.triagedAt) : null,
    priority: data.priority ?? null,
    offTodo: data.offTodo ?? false,
  });
}

function toMilestone(data: MilestoneResponseDto): MilestoneEntity {
  return new MilestoneEntity(
    data.id,
    data.projectId,
    data.name,
    data.startDate ?? null,
    data.targetDate ?? null,
    data.doneCount,
    data.totalCount,
    new Date(data.createdAt),
  );
}

/**
 * What a Start session sends: New session's input for a session a host runs or
 * starts (Claude Code's cloud among them), or a vendor's cloud launch with no
 * host — either filed under the task's project by the API — and where the
 * person saw the card.
 */
export type StartTaskSessionInput = (
  | { session: CreateSessionInput & { projectId?: never }; cloud?: never }
  | { cloud: Omit<StartCloudSessionInput, 'projectId'>; session?: never }
) & {
  seenStatus: TaskStatus;
  idempotencyKey: string;
};

export interface StartedTaskSession {
  task: Task;
  sessionId: string;
  /** `host_offline` when the session waits for its host. */
  hints: string[];
}

@injectable()
export class TasksRepository {
  /**
   * One page of the tasks `filter` keeps, in board order: the first without
   * a cursor, then the one after the page whose `nextCursor` is passed.
   */
  findPage(filter: TaskFilter, cursor?: string, limit?: number): Promise<TaskListPage> {
    return callApi(TasksErrors.FETCH_LIST_FAILED, async (api) => {
      const { data, meta } = await api.body(
        heyApiSdk.findTasks({
          query: {
            ...listQueryOf(filter),
            ...(limit ? { limit } : {}),
            ...(cursor ? { cursor } : {}),
          },
        }),
        (body) => Array.isArray(body.data),
      );
      return { tasks: data.map(toTask), total: meta.total, nextCursor: meta.nextCursor ?? null };
    });
  }

  /**
   * Every task `filter` keeps, walked by cursor at the largest page the API
   * allows, up to {@link TASK_WALK_PAGES_MAX} pages: for a read narrowed to
   * what one screen draws (a calendar's window, a day of To do, the Inbox's),
   * never the whole list. The first page failing is the read failing; a later
   * one keeps the tasks read until then and says it stopped short, as
   * reaching the bound does.
   */
  async findEvery(filter: TaskFilter): Promise<TaskWalk> {
    const { items, stoppedShort } = await walkPages({
      readPage: async (cursor?: string): Promise<WalkedPage<Task, string>> => {
        const page = await this.findPage(filter, cursor, TASK_LIST_PAGE_MAX);
        return { items: page.tasks, next: page.nextCursor };
      },
      maxPages: TASK_WALK_PAGES_MAX,
      stoppedShort: TasksErrors.LIST_STOPPED_SHORT,
      keyOf: (task) => task.id,
    });
    return { tasks: items, stoppedShort };
  }

  /** One task, or null when it is gone (deleted, or never the caller's). */
  findOne(id: string): Promise<Task | null> {
    return callApi(TasksErrors.FETCH_TASK_FAILED, async (api) => {
      try {
        return toTask(await api.body(heyApiSdk.findTask({ path: { id } })));
      } catch (error) {
        if (error instanceof AppError && error.status === 404) return null;
        throw error;
      }
    });
  }

  /** The workspace's tasks counted per project and per milestone, by the API. */
  findBreakdown(): Promise<TaskBreakdown> {
    return callApi(TasksErrors.FETCH_LIST_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findTaskBreakdown(),
        (body) => typeof body.total === 'number',
      );
      return toBreakdown(data);
    });
  }

  /**
   * One page of a board column, narrowed as the board is: the first without a
   * cursor, then the one after the page whose `nextCursor` is passed. A board
   * narrowed to no project has no cards, and asks nothing.
   */
  findColumn(status: TaskStatus, filter: BoardFilter, cursor?: string): Promise<TaskColumnPage> {
    if (filter.projectIds?.length === 0) {
      return Promise.resolve({ tasks: [], total: 0, nextCursor: null });
    }
    return callApi(TasksErrors.FETCH_LIST_FAILED, async (api) => {
      const { data, meta } = await api.body(
        heyApiSdk.findTaskColumn({
          path: { status },
          query: {
            ...(filter.projectIds ? { projectIds: filter.projectIds.join(',') } : {}),
            ...(filter.milestoneId ? { milestoneId: filter.milestoneId } : {}),
            ...(cursor ? { cursor } : {}),
          },
        }),
        (body) => Array.isArray(body.data),
      );
      return { tasks: data.map(toTask), total: meta.total, nextCursor: meta.nextCursor ?? null };
    });
  }

  /**
   * The board header's counts under `filter`, counted by the API; overdue is
   * counted against `today`, the reader's day. A board narrowed to no project
   * counts nothing, without asking.
   */
  findCounts(filter: BoardFilter, today: string): Promise<BoardCounts> {
    if (filter.projectIds?.length === 0) {
      return Promise.resolve({ open: 0, doing: 0, done: 0, overdue: 0 });
    }
    return callApi(TasksErrors.FETCH_LIST_FAILED, async (api) => {
      const counts = await api.body(
        heyApiSdk.findTaskCounts({
          query: {
            today,
            ...(filter.projectIds ? { projectIds: filter.projectIds.join(',') } : {}),
            ...(filter.milestoneId ? { milestoneId: filter.milestoneId } : {}),
          },
        }),
        (body) => typeof body.open === 'number',
      );
      return {
        open: counts.open,
        doing: counts.doing,
        done: counts.done,
        overdue: counts.overdue,
      };
    });
  }

  create(input: TaskInput): Promise<Task> {
    return callApi(TasksErrors.SAVE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.createTask({ body: { status: 'todo', ...input } }));
      return toTask(data);
    });
  }

  /**
   * Save an edit. The API takes a new status as a move, not in the edit: the
   * other fields go first, so a refused edit moves nothing, then the task goes
   * to the end of its new column, as Move to does.
   */
  update(id: string, { status, ...changes }: Partial<TaskInput>): Promise<Task> {
    return callApi(TasksErrors.SAVE_FAILED, async (api) => {
      const edit = () => heyApiSdk.updateTask({ path: { id }, body: changes });
      if (status === undefined) return toTask(await api.body(edit()));
      if (Object.keys(changes).length > 0) await api.body(edit());
      const move = moveBodyOf({ status, position: 'end' });
      return toTask(await api.body(heyApiSdk.moveTask({ path: { id }, body: move })));
    });
  }

  move(id: string, move: TaskMove): Promise<Task> {
    return callApi(TasksErrors.MOVE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.moveTask({ path: { id }, body: moveBodyOf(move) }));
      return toTask(data);
    });
  }

  remove(id: string): Promise<void> {
    return callApi(TasksErrors.DELETE_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteTask({ path: { id } }));
    });
  }

  startSession(id: string, input: StartTaskSessionInput): Promise<StartedTaskSession> {
    return callApi(TasksErrors.START_SESSION_FAILED, async (api) => {
      const headers = { 'Idempotency-Key': input.idempotencyKey };
      const data = await api.body(
        input.cloud
          ? heyApiSdk.startTaskCloudSession({
              path: { id },
              body: {
                cloud: toStartCloudSessionRequest(input.cloud),
                seenStatus: input.seenStatus,
              },
              headers,
            })
          : heyApiSdk.startTaskSession({
              path: { id },
              body: {
                session: toCreateSessionRequest(input.session),
                seenStatus: input.seenStatus,
              },
              headers,
            }),
      );
      return { task: toTask(data.task), sessionId: data.sessionId, hints: data.hints };
    });
  }

  linkSession(id: string, sessionId: string, seenStatus: TaskStatus): Promise<Task> {
    return callApi(TasksErrors.LINK_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.linkTaskSession({ path: { id, sessionId }, body: { seenStatus } }),
      );
      return toTask(data);
    });
  }

  /** Take up a task an agent made without planning it: it leaves the Inbox. */
  triage(id: string): Promise<Task> {
    return callApi(TasksErrors.SAVE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.triageTask({ path: { id } }));
      return toTask(data);
    });
  }

  unlinkSession(id: string, sessionId: string): Promise<Task> {
    return callApi(TasksErrors.LINK_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.unlinkTaskSession({ path: { id, sessionId } }));
      return toTask(data);
    });
  }

  findStats(query: PlanStatsQuery): Promise<PlanStats> {
    return callApi(TasksErrors.FETCH_STATS_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findPlanStats({ query: { ...query, compare: 'true' } }),
      );
      return toPlanStats(data);
    });
  }

  findWorkAnalytics(query: WorkAnalyticsQuery): Promise<WorkAnalytics> {
    return callApi(TasksErrors.FETCH_WORK_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findWorkAnalytics({ query }));
      return toWorkAnalytics(data);
    });
  }

  /** One page of the Work tab's open milestones, late ones first. */
  findWorkMilestones(query: WorkMilestonesQuery): Promise<WorkMilestonePage> {
    return callApi(TasksErrors.FETCH_WORK_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findWorkMilestones({ query }));
      return toWorkMilestonePage(data);
    });
  }

  /**
   * One page of the milestones, oldest first, narrowed to a project and to `q`
   * (a name, as the API matches it). Without `cursor` it is the first page.
   */
  findMilestonePage(filter: MilestoneListFilter = {}): Promise<MilestonePage> {
    // An empty `projectIds` is a scope of no projects (a filter naming one that is gone), never
    // every project: the API is not asked.
    if (filter.projectIds && filter.projectIds.length === 0 && !filter.projectId)
      return Promise.resolve({ items: [], total: 0, next: null });
    return callApi(TasksErrors.FETCH_MILESTONES_FAILED, async (api) => {
      const q = filter.q ? searchQueryOf(filter.q, MILESTONES_QUERY_MAX) : '';
      const data = await api.body(
        heyApiSdk.findMilestones({
          query: {
            ...(filter.projectId ? { projectId: filter.projectId } : {}),
            ...(filter.projectIds?.length ? { projectIds: filter.projectIds.join(',') } : {}),
            ...(q ? { q } : {}),
            ...(filter.cursor ? { cursor: filter.cursor } : {}),
            ...(filter.limit ? { limit: filter.limit } : {}),
          },
        }),
        (body) => Array.isArray(body.data),
      );
      return {
        items: data.data.map(toMilestone),
        total: data.meta.total,
        next: data.meta.nextCursor,
      };
    });
  }

  /**
   * Every milestone of the workspace, oldest first, walked a page at a time at
   * the largest page the API allows, up to {@link MILESTONE_WALK_PAGES_MAX}
   * pages: what the board, the timeline and a task's card look a milestone up
   * in. The first page failing is the read failing; a later one, or reaching
   * the bound, keeps what was read and says it stopped short. `projectId`
   * walks one project's, asked of the API, for a page that shows only those.
   */
  findEveryMilestone(filter: Pick<MilestoneListFilter, 'projectId'> = {}): Promise<MilestoneWalk> {
    return walkPages({
      readPage: async (cursor?: string) => {
        const page = await this.findMilestonePage({
          ...filter,
          cursor,
          limit: PAGINATION.MAX_LIMIT,
        });
        return { items: page.items, next: page.next };
      },
      maxPages: MILESTONE_WALK_PAGES_MAX,
      stoppedShort: TasksErrors.MILESTONES_STOPPED_SHORT,
      keyOf: (milestone) => milestone.id,
    });
  }

  /** One milestone, by its id: a pick that is not on the page a picker holds. */
  findMilestone(id: string): Promise<MilestoneEntity> {
    return callApi(TasksErrors.FETCH_MILESTONE_FAILED, async (api) =>
      toMilestone(await api.body(heyApiSdk.findMilestone({ path: { id } }))),
    );
  }

  createMilestone(input: MilestoneInput): Promise<MilestoneEntity> {
    return callApi(TasksErrors.SAVE_MILESTONE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.createMilestone({ body: input }));
      return toMilestone(data);
    });
  }

  updateMilestone(id: string, input: Partial<MilestoneInput>): Promise<MilestoneEntity> {
    return callApi(TasksErrors.SAVE_MILESTONE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.updateMilestone({ path: { id }, body: input }));
      return toMilestone(data);
    });
  }

  removeMilestone(id: string): Promise<void> {
    return callApi(TasksErrors.DELETE_MILESTONE_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteMilestone({ path: { id } }));
    });
  }
}

/** How far {@link TasksRepository.findEveryMilestone} walks: a thousand milestones. */
const MILESTONE_WALK_PAGES_MAX = 10;

/** A filter as `GET /tasks` reads it: each set field as its query parameter. */
function listQueryOf(filter: TaskFilter) {
  const { statuses, blocked, blockedOrDoing, awaitingTriage, todo, ...ids } = filter;
  return {
    ...ids,
    ...(statuses ? { status: statuses.join(',') } : {}),
    ...(blocked !== undefined ? { blocked: flag(blocked) } : {}),
    ...(blockedOrDoing !== undefined ? { blockedOrDoing: flag(blockedOrDoing) } : {}),
    ...(awaitingTriage !== undefined ? { awaitingTriage: flag(awaitingTriage) } : {}),
    ...(todo ? { todoDay: todo.day, today: todo.today, timeZone: todo.timeZone } : {}),
  };
}

const flag = (value: boolean) => (value ? 'true' : 'false') as 'true' | 'false';

function toBreakdown(data: TaskBreakdownResponseDto): TaskBreakdown {
  const tally = ({ total, done }: TaskTally): TaskTally => ({ total, done });
  return {
    total: data.total,
    byProject: Object.fromEntries(data.projects.map((row) => [row.projectId, tally(row)])),
    byMilestone: Object.fromEntries(data.milestones.map((row) => [row.milestoneId, tally(row)])),
  };
}

/** What was not measured, as `null` whether the API left it out or sent it. */
function toDuration(data: WorkDurationDto): WorkDuration {
  return {
    medianHours: data.medianHours ?? null,
    p75Hours: data.p75Hours ?? null,
    count: data.count,
  };
}

function toWorkRow(data: WorkRowDto): WorkRow {
  return {
    ...data,
    name: data.name ?? null,
    projectId: data.projectId ?? null,
    cycleTime: toDuration(data.cycleTime),
    costUsd: data.costUsd ?? null,
    costPerCompletedUsd: data.costPerCompletedUsd ?? null,
  };
}

function toWorkAnalytics(data: WorkAnalyticsResponseDto): WorkAnalytics {
  const { tiles } = data;
  return {
    from: data.from,
    to: data.to,
    days: data.days,
    weeks: data.weeks,
    tiles: {
      ...tiles,
      cycleTime: toDuration(tiles.cycleTime),
      costPerCompleted: {
        costUsd: tiles.costPerCompleted.costUsd ?? null,
        reason: tiles.costPerCompleted.reason ?? null,
      },
    },
    createdByDay: data.createdByDay,
    completedByPersonByDay: data.completedByPersonByDay,
    completedByAgentByDay: data.completedByAgentByDay,
    stages: data.stages.map((week) => ({
      ...week,
      todo: week.todo ?? null,
      doing: week.doing ?? null,
      review: week.review ?? null,
    })),
    openMilestones: data.openMilestones,
    todoMeasuredFrom: data.todoMeasuredFrom ?? null,
    todo: data.todo.map((day) => ({
      day: day.day,
      planned: day.planned ?? null,
      done: day.done ?? null,
    })),
    projects: data.projects.map(toWorkRow),
    milestoneRows: data.milestoneRows.map(toWorkRow),
  };
}

/** A page of open milestones, with what has no date as `null` whether the API left it out or sent it. */
function toWorkMilestonePage({ data, meta }: WorkMilestonesResponseDto): WorkMilestonePage {
  return {
    rows: data.map((milestone) => ({
      ...milestone,
      targetDate: milestone.targetDate ?? null,
      projectedDate: milestone.projectedDate ?? null,
    })),
    total: meta.total,
    page: meta.page,
    limit: meta.limit,
    pages: meta.totalPages,
  };
}
