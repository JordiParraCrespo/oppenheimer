import type { TaskStatus } from '../schemas/task.schema.js';

/**
 * Which tasks To do lists on a day, and why: the one rule the console draws
 * the day by and `GET /tasks?todoDay=` reads in SQL. The API's predicate is
 * held to this function case by case against Postgres
 * (`apps/api/src/tasks/__tests__/tasks.integration.spec.ts`), so the two
 * cannot drift.
 *
 * Every day here is a calendar day (`YYYY-MM-DD`) in the reader's zone:
 * `today` is theirs, always passed in, and "ticked done that day" is
 * `completedAt` read in `timeZone`.
 */

/** What of a task its place on To do depends on. */
export interface TodoDayTask {
  status: TaskStatus;
  dueDate: string | null;
  focusDate: string | null;
  /** When it was ticked done: a `Date`, or an ISO 8601 instant. */
  completedAt: Date | string | null;
  /** Its person took it off To do: it is on no day until it gets a TODO day again. */
  offTodo: boolean;
}

/** The day To do shows, the reader's today and their IANA zone. */
export interface TodoDay {
  day: string;
  today: string;
  timeZone: string;
}

/**
 * Why a task is on the day: put on it or due on it (`day`); put on an
 * earlier day and not done yet (`carried`); or due before today and not done
 * (`overdue`). A task that is more than one is the first of these.
 */
export type TodoReason = 'day' | 'carried' | 'overdue';

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** The calendar day an instant falls on in `timeZone`, `YYYY-MM-DD`. */
export function calendarDayIn(instant: Date | string, timeZone: string): string {
  let format = dayFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormats.set(timeZone, format);
  }
  const parts = format.formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * Every reason `task` is on To do's `on.day`, in the order a reason wins
 * (`day`, `carried`, `overdue`); empty when it is not on the day:
 *
 * - its own: due on the day or put on it, done or not;
 * - carried: put on an earlier day, and still open on today or a later day
 *   (today's comes along to tomorrow), or ticked done on the day itself;
 * - overdue: due before today and still open, on today or a later day (a due
 *   date turns overdue only once today has passed it), or due before the day
 *   and ticked done on it.
 *
 * Ticked done on the day keeps a carried or overdue task there, so finishing
 * it does not make it vanish; a past day lists its own and what was finished
 * on it. A task taken off To do (`offTodo`) is on no day, whatever its dates.
 */
export function todoReasonsOf(task: TodoDayTask, on: TodoDay): TodoReason[] {
  if (task.offTodo) return [];
  const { day, today } = on;
  const done = task.status === 'done';
  const doneThatDay =
    done && task.completedAt !== null && calendarDayIn(task.completedAt, on.timeZone) === day;
  const upcoming = day >= today;
  const reasons: TodoReason[] = [];
  if (task.dueDate === day || task.focusDate === day) reasons.push('day');
  if (task.focusDate !== null && task.focusDate < day && (done ? doneThatDay : upcoming)) {
    reasons.push('carried');
  }
  if (
    task.dueDate !== null &&
    (done ? task.dueDate < day && doneThatDay : upcoming && task.dueDate < today)
  ) {
    reasons.push('overdue');
  }
  return reasons;
}

/** Why `task` is on To do's `on.day` (the reason that wins), or `null` when it is not. */
export function todoReasonOf(task: TodoDayTask, on: TodoDay): TodoReason | null {
  return todoReasonsOf(task, on)[0] ?? null;
}
