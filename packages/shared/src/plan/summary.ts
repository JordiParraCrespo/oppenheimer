import type { TaskStatus } from '../schemas/task.schema.js';

/**
 * Where each project stands, from its tasks and milestones: the facts a
 * project's overview draws and an agent answers from. One pure
 * function so the console and the API cannot compute them two ways.
 *
 * `today` is the viewer's calendar day, `YYYY-MM-DD`, always passed in: what
 * is overdue depends on where the person is, never on a server's clock.
 */

export interface PlanSummaryTask {
  id: string;
  projectId: string;
  milestoneId: string | null;
  status: TaskStatus;
  title: string;
  dueDate: string | null;
  blockedReason: string | null;
}

export interface PlanSummaryMilestone {
  id: string;
  projectId: string;
  name: string;
  targetDate: string | null;
}

/** A task that waits on a person: marked blocked, or past its due date. Blocked wins. */
export interface PlanNeedsInput {
  taskId: string;
  title: string;
  reason: 'blocked' | 'overdue';
  /** The blocked reason, or the due date it is overdue since. */
  detail: string;
}

export interface PlanTaskRef {
  taskId: string;
  title: string;
  dueDate: string | null;
}

export interface MilestoneSummary {
  milestoneId: string;
  name: string;
  targetDate: string | null;
  done: number;
  total: number;
  /** It has tasks and every one is done. */
  completed: boolean;
}

/**
 * The project's state as one word: something needs a person, work is under
 * way, everything is done, work waits to start, or there is nothing yet.
 */
export type ProjectPlanStatus = 'needs_input' | 'in_progress' | 'completed' | 'queued' | 'idle';

export interface ProjectPlanSummary {
  projectId: string;
  done: number;
  total: number;
  doing: PlanTaskRef[];
  needsInput: PlanNeedsInput[];
  /** The open task due soonest, overdue ones included. */
  nextDue: PlanTaskRef | null;
  /** The open milestone with the nearest target date. */
  nextMilestone: MilestoneSummary | null;
  milestones: MilestoneSummary[];
  status: ProjectPlanStatus;
}

export interface PlanTotals {
  done: number;
  total: number;
  doing: number;
  needsInput: number;
  milestones: number;
  milestonesCompleted: number;
}

function byDate(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

function statusOf(
  tasks: Pick<PlanTotals, 'done' | 'total' | 'doing' | 'needsInput'>,
): ProjectPlanStatus {
  if (tasks.needsInput > 0) return 'needs_input';
  if (tasks.doing > 0) return 'in_progress';
  if (tasks.total === 0) return 'idle';
  return tasks.done === tasks.total ? 'completed' : 'queued';
}

/** `rows` by key, the keys and the rows of each in the order they came. */
function groupBy<Row, Key>(rows: readonly Row[], keyOf: (row: Row) => Key): Map<Key, Row[]> {
  const groups = new Map<Key, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** One summary per project that has a task or a milestone, in the order they first appear. */
export function summarizePlan(
  tasks: readonly PlanSummaryTask[],
  milestones: readonly PlanSummaryMilestone[],
  today: string,
): ProjectPlanSummary[] {
  const tasksOf = groupBy(tasks, (task) => task.projectId);
  const milestonesOf = groupBy(milestones, (milestone) => milestone.projectId);

  return [...new Set([...tasksOf.keys(), ...milestonesOf.keys()])].map((projectId) => {
    const own = tasksOf.get(projectId) ?? [];
    const byMilestone = groupBy(own, (task) => task.milestoneId);
    const open = own.filter((task) => task.status !== 'done');
    const ref = (task: PlanSummaryTask): PlanTaskRef => ({
      taskId: task.id,
      title: task.title,
      dueDate: task.dueDate,
    });

    const needsInput: PlanNeedsInput[] = [];
    for (const task of open) {
      if (task.blockedReason) {
        needsInput.push({
          taskId: task.id,
          title: task.title,
          reason: 'blocked',
          detail: task.blockedReason,
        });
      } else if (task.dueDate !== null && task.dueDate < today) {
        needsInput.push({
          taskId: task.id,
          title: task.title,
          reason: 'overdue',
          detail: task.dueDate,
        });
      }
    }

    const milestoneSummaries = (milestonesOf.get(projectId) ?? []).map(
      (milestone): MilestoneSummary => {
        const grouped = byMilestone.get(milestone.id) ?? [];
        const done = grouped.filter((task) => task.status === 'done').length;
        return {
          milestoneId: milestone.id,
          name: milestone.name,
          targetDate: milestone.targetDate,
          done,
          total: grouped.length,
          completed: grouped.length > 0 && done === grouped.length,
        };
      },
    );

    const nextDue =
      open
        .filter((task) => task.dueDate !== null)
        .sort((a, b) => byDate(a.dueDate, b.dueDate))
        .map(ref)[0] ?? null;
    const nextMilestone =
      milestoneSummaries
        .filter((milestone) => !milestone.completed && milestone.targetDate !== null)
        .sort((a, b) => byDate(a.targetDate, b.targetDate))[0] ?? null;

    const done = own.length - open.length;
    const doing = own.filter((task) => task.status === 'doing').map(ref);
    const status = statusOf({
      done,
      total: own.length,
      doing: doing.length,
      needsInput: needsInput.length,
    });

    return {
      projectId,
      done,
      total: own.length,
      doing,
      needsInput,
      nextDue,
      nextMilestone,
      milestones: milestoneSummaries,
      status,
    };
  });
}

/** The workspace's totals over every project's summary. */
export function totalPlan(summaries: readonly ProjectPlanSummary[]): PlanTotals {
  return summaries.reduce<PlanTotals>(
    (totals, project) => ({
      done: totals.done + project.done,
      total: totals.total + project.total,
      doing: totals.doing + project.doing.length,
      needsInput: totals.needsInput + project.needsInput.length,
      milestones: totals.milestones + project.milestones.length,
      milestonesCompleted:
        totals.milestonesCompleted + project.milestones.filter((m) => m.completed).length,
    }),
    { done: 0, total: 0, doing: 0, needsInput: 0, milestones: 0, milestonesCompleted: 0 },
  );
}
