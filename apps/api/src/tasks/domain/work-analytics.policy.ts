import { TASK_STATUSES, type TaskStatus, WORK_STAGES, type WorkStage } from '@oppenheimer/shared';
import { divideExact, sumExact } from '@oppenheimer/shared/decimal';
import { CostTally } from '@oppenheimer/shared/pricing';
import { Duration } from '@oppenheimer/shared/time';

/**
 * Analytics' Work tab, from Plan's event log: what was completed and how long
 * it took, where tasks waited, how the open milestones are going, whether the
 * To do list was kept, and the same by project and milestone. Pure: the query
 * handler reads the rows and hands them here.
 */

const HOUR_MS = Duration.hours(1).toMilliseconds();
/** How far back a milestone's pace is read: the last four weeks. */
export const PACE_DAYS = 28;

/** One `plan_event` row of a task, with the day it happened on in the reader's zone. */
export interface WorkEvent {
  taskId: string;
  kind: string;
  /** Where the task was filed when it happened. */
  projectId: string;
  milestoneId: string | null;
  actorType: 'user' | 'agent';
  payload: Record<string, unknown>;
  /** Epoch milliseconds. */
  at: number;
  day: string;
}

/** A task's row as it is now; absent once the task is deleted. */
export interface WorkTask {
  id: string;
  projectId: string;
  milestoneId: string | null;
  status: TaskStatus;
  dueDate: string | null;
  focusDate: string | null;
  offTodo: boolean;
}

export interface WorkMilestone {
  id: string;
  name: string;
  projectId: string;
  targetDate: string | null;
  done: number;
  total: number;
}

/** A milestone the report names: its rows are titled by it and filed under its project. */
export type WorkMilestoneName = Pick<WorkMilestone, 'id' | 'name' | 'projectId'>;

/** One session's measures over the range: the reader's time on it and its tokens priced. */
export interface WorkSessionMeasure {
  sessionId: string;
  projectId: string;
  attendedSeconds: number;
  tokens: number;
  /** What the priced tokens cost; tokens of a model with no price add nothing. */
  costUsd: number;
  unpricedTokens: number;
}

/** A session on a task, with the milestone the task is on now. */
export interface WorkSessionLink {
  taskId: string;
  sessionId: string;
  milestoneId: string | null;
}

export interface DurationSummary {
  medianHours: number | null;
  p75Hours: number | null;
  count: number;
}

/** A completion in the range, and how long its task took from creation. */
export interface WorkCompletion {
  taskId: string;
  projectId: string;
  milestoneId: string | null;
  day: string;
  byAgent: boolean;
  cycleHours: number | null;
  /** The due date the task had when it was completed. */
  dueDate: string | null;
}

/** A spell in one column, closed by the task leaving it. */
export interface WorkStint {
  stage: WorkStage;
  hours: number;
  /** The day it left, in the reader's zone. */
  leftDay: string;
  /** Where the task was filed when it left. */
  projectId: string;
}

/** The value at `q` (0 to 1) of `values`, between the two nearest when it falls between them. */
export function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  const a = sorted[low] as number;
  const b = sorted[high] as number;
  return a + (b - a) * (at - low);
}

/** Median and p75, never the mean: one task open for a month must not move the headline. */
export function summarize(hours: readonly number[]): DurationSummary {
  return {
    medianHours: quantile(hours, 0.5),
    p75Hours: quantile(hours, 0.75),
    count: hours.length,
  };
}

/** The Monday of a day's week, `YYYY-MM-DD`. */
export function weekOf(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function statusOf(value: unknown): TaskStatus | null {
  return TASK_STATUSES.find((status) => status === value) ?? null;
}

function stageOf(value: TaskStatus | null): WorkStage | null {
  return WORK_STAGES.find((stage) => stage === value) ?? null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function dueOf(side: unknown): string | null {
  return typeof side === 'object' && side !== null
    ? text((side as Record<string, unknown>).dueDate)
    : null;
}

/**
 * The value a task's field held after its first `cut` events: the last change
 * before the cut says what it became, else the first change after it says what
 * it was, else it never changed and the row holds it.
 */
function fieldAt<T>(
  events: readonly WorkEvent[],
  cut: number,
  kind: string,
  after: (event: WorkEvent) => T,
  before: (event: WorkEvent) => T,
  now: T,
): T {
  for (let i = cut - 1; i >= 0; i -= 1) {
    const event = events[i] as WorkEvent;
    if (event.kind === kind) return after(event);
  }
  for (let i = cut; i < events.length; i += 1) {
    const event = events[i] as WorkEvent;
    if (event.kind === kind) return before(event);
  }
  return now;
}

function dueAt(events: readonly WorkEvent[], cut: number, task: WorkTask | undefined) {
  return fieldAt(
    events,
    cut,
    'rescheduled',
    (event) => dueOf(event.payload.to),
    (event) => dueOf(event.payload.from),
    task?.dueDate ?? null,
  );
}

function focusAt(
  events: readonly WorkEvent[],
  cut: number,
  task: WorkTask | undefined,
): { focusDate: string | null; offTodo: boolean } {
  return fieldAt(
    events,
    cut,
    'focused',
    (event) => ({ focusDate: text(event.payload.to), offTodo: event.payload.offTodo === true }),
    (event) => ({
      focusDate: text(event.payload.from),
      offTodo: event.payload.wasOffTodo === true,
    }),
    { focusDate: task?.focusDate ?? null, offTodo: task?.offTodo ?? false },
  );
}

/**
 * Each completion of one task in the range (its events oldest first), with
 * its cycle time from the task's creation and the due date it had then. A
 * task completed, reopened and completed again counts each time.
 */
export function completionsOf(
  events: readonly WorkEvent[],
  task: WorkTask | undefined,
  inRange: (day: string) => boolean,
): WorkCompletion[] {
  const created = events.find((event) => event.kind === 'created');
  const out: WorkCompletion[] = [];
  events.forEach((event, index) => {
    if (event.kind !== 'completed' || !inRange(event.day)) return;
    out.push({
      taskId: event.taskId,
      projectId: event.projectId,
      milestoneId: event.milestoneId,
      day: event.day,
      byAgent: event.actorType === 'agent',
      cycleHours: created ? (event.at - created.at) / HOUR_MS : null,
      dueDate: dueAt(events, index, task),
    });
  });
  return out;
}

/** On or before its due date, read as calendar days in the reader's zone. */
export function isOnTime(completion: Pick<WorkCompletion, 'day' | 'dueDate'>): boolean | null {
  return completion.dueDate === null ? null : completion.day <= completion.dueDate;
}

/**
 * The spells one task spent in To do, Doing and Review that ended, from its
 * events oldest first. A move names the column it left (`status_changed`
 * and `completed` carry `from`), which is also how a task's first column is
 * known: `created` says nothing of it. A reopening starts a spell in the
 * column it went to; a spell still running when the log ends is not counted,
 * so a task that never moved adds nothing.
 */
export function stintsOf(events: readonly WorkEvent[]): WorkStint[] {
  const out: WorkStint[] = [];
  let stage: TaskStatus | null = null;
  let since: number | null = null;
  const close = (left: TaskStatus | null, event: WorkEvent) => {
    const closed = stageOf(left ?? stage);
    if (since !== null && closed !== null) {
      out.push({
        stage: closed,
        hours: (event.at - since) / HOUR_MS,
        leftDay: event.day,
        projectId: event.projectId,
      });
    }
  };
  for (const event of events) {
    switch (event.kind) {
      case 'created':
        stage = null;
        since = event.at;
        break;
      case 'status_changed':
        close(statusOf(event.payload.from), event);
        stage = statusOf(event.payload.to);
        since = event.at;
        break;
      case 'completed':
        close(statusOf(event.payload.from), event);
        stage = 'done';
        since = event.at;
        break;
      case 'reopened':
        stage = statusOf(event.payload.to);
        since = event.at;
        break;
      case 'deleted':
        stage = null;
        since = null;
        break;
    }
  }
  return out;
}

export interface WorkStageWeek {
  weekStart: string;
  /** Median hours of the spells in each column that ended in the week; null for none. */
  todo: number | null;
  doing: number | null;
  review: number | null;
  /** How many spells the week's medians are of. */
  moves: number;
}

/** The median wait per column for each week, by the week the spell ended in. */
export function stageWeeks(
  stints: readonly Pick<WorkStint, 'stage' | 'hours' | 'leftDay'>[],
  weeks: readonly string[],
): WorkStageWeek[] {
  return weeks.map((weekStart) => {
    const inWeek = stints.filter((stint) => weekOf(stint.leftDay) === weekStart);
    const of = (stage: WorkStage) =>
      quantile(
        inWeek.filter((stint) => stint.stage === stage).map((stint) => stint.hours),
        0.5,
      );
    return {
      weekStart,
      todo: of('todo'),
      doing: of('doing'),
      review: of('review'),
      moves: inWeek.length,
    };
  });
}

export interface MilestoneProjection {
  /** When it reaches 100% at the last four weeks' pace; null when it has no pace or nothing left. */
  projectedDate: string | null;
  late: boolean;
  /** Tasks completed per week over the last four weeks. */
  pacePerWeek: number;
}

/**
 * When a milestone finishes at the pace of the last four weeks, against its
 * target. With no pace it has no projection, and is late once its target has
 * passed with work left. The days left are counted in whole numbers, as the
 * milestones' page orders them in SQL, so the order and the flag agree.
 */
export function projectMilestone(
  milestone: Pick<WorkMilestone, 'done' | 'total' | 'targetDate'>,
  completedLastFourWeeks: number,
  today: string,
): MilestoneProjection {
  const remaining = milestone.total - milestone.done;
  const pacePerDay = completedLastFourWeeks / PACE_DAYS;
  const pacePerWeek = pacePerDay * 7;
  if (remaining <= 0) return { projectedDate: null, late: false, pacePerWeek };
  if (pacePerDay === 0) {
    return {
      projectedDate: null,
      late: milestone.targetDate !== null && milestone.targetDate < today,
      pacePerWeek,
    };
  }
  const projectedDate = addDays(today, Math.ceil((remaining * PACE_DAYS) / completedLastFourWeeks));
  return {
    projectedDate,
    late: milestone.targetDate !== null && projectedDate > milestone.targetDate,
    pacePerWeek,
  };
}

/** The first day pace is read from, for a range ending `today`. */
export function paceFrom(today: string): string {
  return addDays(today, -(PACE_DAYS - 1));
}

export interface WorkTodoDay {
  day: string;
  /** Null before the log of TODO days began: not measured, not none. */
  planned: number | null;
  done: number | null;
}

/**
 * Each day's To do as it was planned: the tasks put on that day or due that
 * day, and not taken off To do, and of those how many were completed that
 * day. A task completed on the day is read as it stood just before; any other
 * as it stood at the day's end, and only while it was not done. Days before
 * `measuredFrom` are not measured, since a TODO day that moved before the log
 * began cannot be known.
 */
export function todoDays(
  events: ReadonlyMap<string, readonly WorkEvent[]>,
  tasks: ReadonlyMap<string, WorkTask>,
  days: readonly string[],
  measuredFrom: string | null,
  projectId: string | null,
): WorkTodoDay[] {
  const ids = new Set([...events.keys(), ...tasks.keys()]);
  return days.map((day) => {
    if (measuredFrom === null || day < measuredFrom) return { day, planned: null, done: null };
    let planned = 0;
    let done = 0;
    for (const id of ids) {
      const log = events.get(id) ?? [];
      const task = tasks.get(id);
      const completedAt = log.findIndex((event) => event.kind === 'completed' && event.day === day);
      const cut = completedAt >= 0 ? completedAt : log.filter((event) => event.day <= day).length;
      if (completedAt < 0 && !openAt(log, cut, task)) continue;
      if (projectId !== null && projectAt(log, cut, task) !== projectId) continue;
      const focus = focusAt(log, cut, task);
      const onList = !focus.offTodo && (focus.focusDate === day || dueAt(log, cut, task) === day);
      if (!onList) continue;
      planned += 1;
      if (completedAt >= 0) done += 1;
    }
    return { day, planned, done };
  });
}

/** Whether the task existed and was not done after its first `cut` events. */
function openAt(log: readonly WorkEvent[], cut: number, task: WorkTask | undefined): boolean {
  if (cut === 0) {
    // Nothing logged yet by then: it did not exist, unless the log holds no creation at all.
    return (
      !log.some((event) => event.kind === 'created') && task !== undefined && task.status !== 'done'
    );
  }
  let open = true;
  for (const event of log.slice(0, cut)) {
    if (event.kind === 'created' || event.kind === 'reopened') open = true;
    if (event.kind === 'completed' || event.kind === 'deleted') open = false;
  }
  return open;
}

function projectAt(
  log: readonly WorkEvent[],
  cut: number,
  task: WorkTask | undefined,
): string | null {
  return log[cut - 1]?.projectId ?? task?.projectId ?? log[0]?.projectId ?? null;
}

/** A move of the due date to a later day, or off a day it had: a slip. Pulled earlier is not one. */
export function isSlip(payload: Record<string, unknown>): boolean {
  const from = dueOf(payload.from);
  const to = dueOf(payload.to);
  return from !== null && (to === null || to > from);
}

/** Each session's time and priced tokens over the range, from the sessions module's rows. */
export function sessionMeasures(
  attention: readonly { sessionId: string; projectId: string; attendedSeconds: number }[],
  tokens: readonly {
    sessionId: string;
    projectId: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  }[],
): Map<string, WorkSessionMeasure> {
  const out = new Map<string, WorkSessionMeasure>();
  const costs = new Map<string, CostTally>();
  const of = (sessionId: string, projectId: string) => {
    let row = out.get(sessionId);
    if (!row) {
      row = { sessionId, projectId, attendedSeconds: 0, tokens: 0, costUsd: 0, unpricedTokens: 0 };
      out.set(sessionId, row);
    }
    return row;
  };
  for (const row of attention)
    of(row.sessionId, row.projectId).attendedSeconds += row.attendedSeconds;
  for (const row of tokens) {
    const measure = of(row.sessionId, row.projectId);
    const count = row.inputTokens + row.outputTokens + row.cacheReadTokens + row.cacheWriteTokens;
    measure.tokens += count;
    const cost = costs.get(row.sessionId) ?? new CostTally();
    costs.set(row.sessionId, cost);
    if (!cost.add(row.model, row)) measure.unpricedTokens += count;
  }
  for (const [sessionId, measure] of out) measure.costUsd = costs.get(sessionId)?.usd() ?? 0;
  return out;
}

/** What a set of sessions cost: null when nothing was measured or none of it had a price. */
export interface WorkCost {
  costUsd: number | null;
  tokens: number;
  attendedSeconds: number;
}

function costOfSessions(measures: Iterable<WorkSessionMeasure | undefined>): WorkCost {
  let tokens = 0;
  let unpriced = 0;
  const costs: number[] = [];
  let attendedSeconds = 0;
  for (const measure of measures) {
    if (!measure) continue;
    tokens += measure.tokens;
    unpriced += measure.unpricedTokens;
    costs.push(measure.costUsd);
    attendedSeconds += measure.attendedSeconds;
  }
  const costUsd = tokens > 0 && unpriced < tokens ? sumExact(costs) : null;
  return { costUsd, tokens, attendedSeconds };
}

export interface WorkRow extends WorkCost {
  /** The project's or the milestone's id. */
  id: string;
  completed: number;
  cycleTime: DurationSummary;
  reopened: number;
  slipped: number;
  costPerCompletedUsd: number | null;
}

export interface WorkSources {
  from: string;
  to: string;
  days: readonly string[];
  weeks: readonly string[];
  projectId: string | null;
  /**
   * Every event of each task followed, oldest first, up to the range's end,
   * then its first reschedule and first focus move after it, which say what
   * those fields held in the range and count as nothing that happened in it.
   */
  events: ReadonlyMap<string, readonly WorkEvent[]>;
  tasks: ReadonlyMap<string, WorkTask>;
  /** Milestone retargets in the range: where each was filed. */
  retargets: readonly { projectId: string; milestoneId: string }[];
  /** The milestones the events, retargets and session links name; a deleted one is absent. */
  milestones: readonly WorkMilestoneName[];
  sessions: ReadonlyMap<string, WorkSessionMeasure>;
  /**
   * The tasks of each session measured, whether or not the task had Plan
   * activity in the range: a session's cost counts toward its tasks' milestones.
   */
  sessionLinks: readonly WorkSessionLink[];
  measuredFrom: string | null;
  blockedNow: number;
}

export interface WorkReport {
  completed: number;
  created: number;
  cycleTime: DurationSummary;
  reopened: number;
  blockedNow: number;
  onTime: { onTime: number; withDueDate: number };
  doneByAgents: number;
  /** The range's cost of the sessions on the tasks it completed, per task completed. */
  costPerCompleted: {
    costUsd: number | null;
    reason: 'none_completed' | 'not_measured' | 'no_price' | null;
  };
  createdByDay: number[];
  completedByPersonByDay: number[];
  completedByAgentByDay: number[];
  stages: WorkStageWeek[];
  todo: WorkTodoDay[];
  projects: WorkRow[];
  milestoneRows: WorkRow[];
}

/** The Work tab's report from what its reads answered. */
export function workReport(sources: WorkSources): WorkReport {
  const inRange = (day: string) => day >= sources.from && day <= sources.to;
  const inProject = (projectId: string) =>
    sources.projectId === null || projectId === sources.projectId;
  const dayIndex = new Map(sources.days.map((day, i) => [day, i]));
  const zeros = () => sources.days.map(() => 0);
  const createdByDay = zeros();
  const completedByPersonByDay = zeros();
  const completedByAgentByDay = zeros();

  const completions: WorkCompletion[] = [];
  const stints: WorkStint[] = [];
  const reopenings: WorkEvent[] = [];
  const slips: WorkEvent[] = [];
  let created = 0;
  for (const [taskId, log] of sources.events) {
    const task = sources.tasks.get(taskId);
    completions.push(...completionsOf(log, task, inRange).filter((c) => inProject(c.projectId)));
    stints.push(
      ...stintsOf(log).filter((stint) => inRange(stint.leftDay) && inProject(stint.projectId)),
    );
    for (const event of log) {
      if (!inRange(event.day) || !inProject(event.projectId)) continue;
      if (event.kind === 'created') {
        created += 1;
        bump(createdByDay, dayIndex.get(event.day));
      }
      if (event.kind === 'reopened') reopenings.push(event);
      if (event.kind === 'rescheduled' && isSlip(event.payload)) slips.push(event);
    }
  }
  for (const completion of completions) {
    bump(
      completion.byAgent ? completedByAgentByDay : completedByPersonByDay,
      dayIndex.get(completion.day),
    );
  }

  const withDue = completions.filter((completion) => isOnTime(completion) !== null);
  const completedTasks = new Set(completions.map((completion) => completion.taskId));
  const completedSessions = new Set(
    sources.sessionLinks
      .filter((link) => completedTasks.has(link.taskId))
      .map((link) => link.sessionId),
  );
  const completedCost = costOfSessions(
    [...completedSessions].map((id) => sources.sessions.get(id)),
  );

  const projectRows = rows(
    (item) => item.projectId,
    completions,
    reopenings,
    slips,
    sources.retargets.filter((row) => inProject(row.projectId)),
    (projectId) =>
      costOfSessions(
        [...sources.sessions.values()].filter((measure) => measure.projectId === projectId),
      ),
    [...sources.sessions.values()]
      .filter((measure) => measure.tokens > 0 || measure.attendedSeconds > 0)
      .map((measure) => measure.projectId)
      .filter(inProject),
  );
  const sessionsOfMilestone = new Map<string, Set<string>>();
  for (const { sessionId, milestoneId } of sources.sessionLinks) {
    if (!milestoneId) continue;
    const set = sessionsOfMilestone.get(milestoneId) ?? new Set<string>();
    set.add(sessionId);
    sessionsOfMilestone.set(milestoneId, set);
  }
  const milestoneProjects = new Map(sources.milestones.map((m) => [m.id, m.projectId]));
  const milestoneRows = rows(
    (item) => item.milestoneId,
    completions,
    reopenings,
    slips,
    sources.retargets.filter((row) => inProject(row.projectId)),
    (milestoneId) =>
      costOfSessions(
        [...(sessionsOfMilestone.get(milestoneId) ?? [])].map((id) => sources.sessions.get(id)),
      ),
    [...sessionsOfMilestone.keys()].filter((id) => {
      const projectId = milestoneProjects.get(id);
      return projectId !== undefined && inProject(projectId);
    }),
  );

  return {
    completed: completions.length,
    created,
    cycleTime: summarize(cycleHoursOf(completions)),
    reopened: reopenings.length,
    blockedNow: sources.blockedNow,
    onTime: {
      onTime: withDue.filter((completion) => isOnTime(completion) === true).length,
      withDueDate: withDue.length,
    },
    doneByAgents: completions.filter((completion) => completion.byAgent).length,
    costPerCompleted: perCompleted(completedTasks.size, completedCost),
    createdByDay,
    completedByPersonByDay,
    completedByAgentByDay,
    stages: stageWeeks(stints, sources.weeks),
    todo: todoDays(
      sources.events,
      sources.tasks,
      sources.days,
      sources.measuredFrom,
      sources.projectId,
    ),
    projects: projectRows,
    milestoneRows,
  };
}

function perCompleted(completed: number, cost: WorkCost): WorkReport['costPerCompleted'] {
  if (completed === 0) return { costUsd: null, reason: 'none_completed' };
  if (cost.tokens === 0) return { costUsd: null, reason: 'not_measured' };
  if (cost.costUsd === null) return { costUsd: null, reason: 'no_price' };
  return { costUsd: divideExact(cost.costUsd, completed), reason: null };
}

function cycleHoursOf(completions: readonly WorkCompletion[]): number[] {
  return completions.flatMap((completion) =>
    completion.cycleHours === null ? [] : [completion.cycleHours],
  );
}

function bump(values: number[], index: number | undefined): void {
  if (index !== undefined) values[index] = (values[index] ?? 0) + 1;
}

/** The table's rows by project or milestone: every key with a completion, a reopening, a slip or a measured session. */
function rows(
  keyOf: (item: { projectId: string; milestoneId: string | null }) => string | null,
  completions: readonly WorkCompletion[],
  reopenings: readonly WorkEvent[],
  slips: readonly WorkEvent[],
  retargets: readonly { projectId: string; milestoneId: string }[],
  costOf: (key: string) => WorkCost,
  measured: readonly string[],
): WorkRow[] {
  const keys = new Set<string>(measured);
  const group = <T extends { projectId: string; milestoneId: string | null }>(
    items: readonly T[],
  ) => {
    const map = new Map<string, T[]>();
    for (const item of items) {
      const key = keyOf(item);
      if (key === null) continue;
      keys.add(key);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return map;
  };
  const done = group(completions);
  const reopened = group(reopenings);
  const slipped = group([...slips, ...retargets]);
  return [...keys]
    .map((id) => {
      const completed = done.get(id) ?? [];
      const cost = costOf(id);
      return {
        id,
        completed: completed.length,
        cycleTime: summarize(cycleHoursOf(completed)),
        reopened: reopened.get(id)?.length ?? 0,
        slipped: slipped.get(id)?.length ?? 0,
        ...cost,
        costPerCompletedUsd:
          completed.length > 0 && cost.costUsd !== null
            ? divideExact(cost.costUsd, completed.length)
            : null,
      };
    })
    .sort((a, b) => b.completed - a.completed || b.attendedSeconds - a.attendedSeconds);
}

/** Every milestone the report can name: those the log, the retargets and the session links carry. */
export function milestonesNamed(
  events: Iterable<readonly Pick<WorkEvent, 'milestoneId'>[]>,
  retargets: readonly { milestoneId: string }[],
  links: readonly Pick<WorkSessionLink, 'milestoneId'>[],
): string[] {
  const ids = new Set<string>();
  for (const log of events)
    for (const event of log) if (event.milestoneId) ids.add(event.milestoneId);
  for (const row of retargets) ids.add(row.milestoneId);
  for (const link of links) if (link.milestoneId) ids.add(link.milestoneId);
  return [...ids];
}

/** An open milestone of the panel's page, with when it finishes at its pace. */
export interface WorkOpenMilestone extends WorkMilestone, MilestoneProjection {}

/**
 * A page of open milestones, each projected from the tasks completed on it in
 * the four weeks to `today`, in the order the page came in.
 */
export function openMilestonesOf(
  rows: readonly (WorkMilestone & { completedLastFourWeeks: number })[],
  today: string,
): WorkOpenMilestone[] {
  return rows.map(({ completedLastFourWeeks, ...milestone }) => ({
    ...milestone,
    ...projectMilestone(milestone, completedLastFourWeeks, today),
  }));
}
