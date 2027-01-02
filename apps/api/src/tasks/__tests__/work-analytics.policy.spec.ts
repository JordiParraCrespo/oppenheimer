import { Duration, Time } from '@oppenheimer/backend-core';
import type { ProjectId, SessionId, TaskId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import {
  completionsOf,
  isOnTime,
  isSlip,
  projectMilestone,
  quantile,
  stageWeeks,
  stintsOf,
  todoDays,
  type WorkEvent,
  type WorkTask,
  workReport,
} from '../domain/work-analytics.policy';

const PROJECT = testId<ProjectId>('project-1');
const T0 = Time.fromDate(new Date('2026-11-30T09:00:00Z'));

function event(
  kind: string,
  hoursAfterT0: number,
  payload: Record<string, unknown> = {},
  extra: Partial<WorkEvent> = {},
): WorkEvent {
  const at = T0.add(Duration.hours(hoursAfterT0)).toEpochMilliseconds();
  return {
    taskId: testId('task-1'),
    kind,
    projectId: PROJECT,
    milestoneId: null,
    actorType: 'user',
    payload,
    at,
    day: new Date(at).toISOString().slice(0, 10),
    ...extra,
  };
}

const row = (patch: Partial<WorkTask> = {}): WorkTask => ({
  id: 'task-1',
  projectId: PROJECT,
  milestoneId: null,
  status: 'todo',
  dueDate: null,
  focusDate: null,
  offTodo: false,
  ...patch,
});

describe('durations are medians with p75', () => {
  // A mean would let one task open for a month move the headline.
  it('reads the middle and the upper quarter, not the mean', () => {
    expect(quantile([1, 2, 3, 100], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 100], 0.75)).toBe(27.25);
    expect(quantile([], 0.5)).toBeNull();
  });
});

describe('cycle time', () => {
  it('runs from the task’s creation to each completion in the range, reopened or not', () => {
    const log = [
      event('created', 0),
      event('completed', 24, { from: 'review' }),
      event('reopened', 30, { to: 'doing' }),
      event('completed', 48, { from: 'doing' }, { actorType: 'agent' }),
    ];
    const completions = completionsOf(log, row(), () => true);
    expect(completions.map((c) => [c.cycleHours, c.byAgent])).toEqual([
      [24, false],
      [48, true],
    ]);
  });

  it('counts only the completions whose day is in the range', () => {
    const log = [event('created', 0), event('completed', 24, { from: 'todo' })];
    expect(completionsOf(log, row(), (day) => day === '2026-11-30')).toEqual([]);
  });
});

describe('on time', () => {
  // The due date that counts is the one the task had when it was completed, not the one it got later.
  it('reads the due date the task had when it was completed', () => {
    const log = [
      event('created', 0),
      event('completed', 24, { from: 'doing' }),
      event('rescheduled', 30, {
        from: { dueDate: '2026-11-30', dueTime: null },
        to: { dueDate: '2026-12-09', dueTime: null },
      }),
    ];
    const [completion] = completionsOf(log, row({ dueDate: '2026-12-09' }), () => true);
    expect(completion.dueDate).toBe('2026-11-30');
    expect(isOnTime(completion)).toBe(false);
  });

  it('leaves a task with no due date out of the count', () => {
    expect(isOnTime({ day: '2026-12-01', dueDate: null })).toBeNull();
    expect(isOnTime({ day: '2026-12-01', dueDate: '2026-12-01' })).toBe(true);
  });
});

describe('where tasks wait', () => {
  it('takes a task’s first column from the move that left it, and counts the last stage before Done', () => {
    const log = [
      event('created', 0),
      event('status_changed', 10, { from: 'todo', to: 'doing' }),
      event('status_changed', 15, { from: 'doing', to: 'review' }),
      event('completed', 45, { from: 'review' }),
    ];
    expect(stintsOf(log).map((s) => [s.stage, s.hours])).toEqual([
      ['todo', 10],
      ['doing', 5],
      ['review', 30],
    ]);
  });

  it('adds nothing for a task that never moved', () => {
    expect(stintsOf([event('created', 0)])).toEqual([]);
  });

  it('starts a spell in the column a reopened task went back to, and leaves Done out', () => {
    const log = [
      event('created', 0),
      event('completed', 5, { from: 'todo' }),
      event('reopened', 20, { to: 'doing' }),
      event('completed', 26, { from: 'doing' }),
    ];
    expect(stintsOf(log).map((s) => [s.stage, s.hours])).toEqual([
      ['todo', 5],
      ['doing', 6],
    ]);
  });

  it('takes each week’s median per column by the week the spell ended in', () => {
    const weeks = stageWeeks(
      [
        { stage: 'review', hours: 2, leftDay: '2026-11-30' },
        { stage: 'review', hours: 10, leftDay: '2026-12-02' },
        { stage: 'review', hours: 4, leftDay: '2026-12-06' },
        { stage: 'doing', hours: 1, leftDay: '2026-12-07' },
      ],
      ['2026-11-30', '2026-12-07'],
    );
    expect(weeks).toEqual([
      { weekStart: '2026-11-30', todo: null, doing: null, review: 4, moves: 3 },
      { weekStart: '2026-12-07', todo: null, doing: 1, review: null, moves: 1 },
    ]);
  });
});

describe('a milestone’s projected finish', () => {
  it('finishes at the last four weeks’ pace, late when that is past its target', () => {
    // 8 tasks in 28 days is 2 a week; 4 left is 14 days.
    expect(
      projectMilestone({ done: 6, total: 10, targetDate: '2026-12-10' }, 8, '2026-12-07'),
    ).toEqual({ projectedDate: '2026-12-21', late: true, pacePerWeek: 2 });
    expect(
      projectMilestone({ done: 6, total: 10, targetDate: '2026-12-31' }, 8, '2026-12-07').late,
    ).toBe(false);
  });

  it('has no projection without a pace, and is late once its target passed with work left', () => {
    expect(
      projectMilestone({ done: 1, total: 3, targetDate: '2026-12-01' }, 0, '2026-12-07'),
    ).toEqual({ projectedDate: null, late: true, pacePerWeek: 0 });
  });
});

describe('the To do list, as it was planned', () => {
  const log = (...events: WorkEvent[]) => new Map([['task-1', events]]);

  it('counts a task planned for a day, and done if it was completed that day', () => {
    const days = todoDays(
      log(
        event('created', 0),
        event('focused', 1, { from: null, to: '2026-12-01', wasOffTodo: false, offTodo: false }),
        event('completed', 26, { from: 'todo' }),
      ),
      new Map([['task-1', row({ status: 'done', focusDate: '2026-12-01' })]]),
      ['2026-11-30', '2026-12-01', '2026-12-02'],
      '2026-11-30',
      null,
    );
    expect(days).toEqual([
      { day: '2026-11-30', planned: 0, done: 0 },
      { day: '2026-12-01', planned: 1, done: 1 },
      { day: '2026-12-02', planned: 0, done: 0 },
    ]);
  });

  // The row holds only the latest day; without the log a moved task would read as planned for its new day only.
  it('keeps a task on the day it was planned for after it moved to another', () => {
    const days = todoDays(
      log(
        event('created', 0),
        event('focused', 1, { from: null, to: '2026-11-30', wasOffTodo: false, offTodo: false }),
        event('focused', 30, {
          from: '2026-11-30',
          to: '2026-12-02',
          wasOffTodo: false,
          offTodo: false,
        }),
      ),
      new Map([['task-1', row({ focusDate: '2026-12-02' })]]),
      ['2026-11-30', '2026-12-01', '2026-12-02'],
      '2026-11-30',
      null,
    );
    expect(days.map((d) => d.planned)).toEqual([1, 0, 1]);
  });

  it('does not count a day before the log of TODO days began as none', () => {
    const days = todoDays(new Map(), new Map(), ['2026-11-29', '2026-11-30'], '2026-11-30', null);
    expect(days[0]).toEqual({ day: '2026-11-29', planned: null, done: null });
    expect(todoDays(new Map(), new Map(), ['2026-11-30'], null, null)[0]?.planned).toBeNull();
  });

  it('leaves out a task due that day that was taken off To do', () => {
    const days = todoDays(
      log(
        event('created', 0),
        event('focused', 1, { from: null, to: null, wasOffTodo: false, offTodo: true }),
      ),
      new Map([['task-1', row({ dueDate: '2026-11-30', offTodo: true })]]),
      ['2026-11-30'],
      '2026-11-30',
      null,
    );
    expect(days[0]?.planned).toBe(0);
  });
});

describe('slips', () => {
  it('is a due date moved later or taken off, not one pulled earlier or first set', () => {
    const due = (dueDate: string | null) => ({ dueDate, dueTime: null });
    expect(isSlip({ from: due('2026-12-01'), to: due('2026-12-03') })).toBe(true);
    expect(isSlip({ from: due('2026-12-01'), to: due(null) })).toBe(true);
    expect(isSlip({ from: due('2026-12-03'), to: due('2026-12-01') })).toBe(false);
    expect(isSlip({ from: due(null), to: due('2026-12-01') })).toBe(false);
  });
});

describe('the report', () => {
  const base = {
    from: '2026-11-30',
    to: '2026-12-06',
    days: [
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ],
    weeks: ['2026-11-30'],
    projectId: null,
    tasks: new Map<string, WorkTask>(),
    retargets: [],
    milestones: [],
    sessionLinks: [],
    measuredFrom: null,
    blockedNow: 0,
  };

  it('prices a completed task by its sessions, and says why when it cannot', () => {
    const events = new Map([
      ['task-1', [event('created', 0), event('completed', 5, { from: 'todo' })]],
    ]);
    const priced = workReport({
      ...base,
      events,
      sessionLinks: [{ taskId: testId('task-1'), sessionId: testId('s1'), milestoneId: null }],
      sessions: new Map([
        [
          's1',
          {
            sessionId: testId('s1'),
            projectId: PROJECT,
            attendedSeconds: 60,
            tokens: 100,
            costUsd: '3',
            unpricedTokens: 0,
          },
        ],
      ]),
    });
    expect(priced.costPerCompleted).toEqual({ costUsd: '3', reason: null });

    const unmeasured = workReport({ ...base, events, sessions: new Map() });
    expect(unmeasured.costPerCompleted).toEqual({ costUsd: null, reason: 'not_measured' });

    const unpriced = workReport({
      ...base,
      events,
      sessionLinks: [{ taskId: testId('task-1'), sessionId: testId('s1'), milestoneId: null }],
      sessions: new Map([
        [
          's1',
          {
            sessionId: testId('s1'),
            projectId: PROJECT,
            attendedSeconds: 0,
            tokens: 100,
            costUsd: '0',
            unpricedTokens: 100,
          },
        ],
      ]),
    });
    expect(unpriced.costPerCompleted).toEqual({ costUsd: null, reason: 'no_price' });
  });

  // $0.105 over three tasks is $0.035 each, a half cent. Regression: divided as
  // floats it is 0.034999999999999996, which rounded a cent down.
  it('shares a cost between tasks to the last digit', () => {
    const tasks = ['task-1', 'task-2', 'task-3'].map((id) => testId<TaskId>(id));
    const done = [event('created', 0), event('completed', 5, { from: 'todo' })];
    const report = workReport({
      ...base,
      events: new Map(
        tasks.map((taskId) => [taskId, done.map((step) => ({ ...step, taskId }))] as const),
      ),
      sessionLinks: tasks.map((taskId) => ({
        taskId,
        sessionId: testId(`of-${taskId}`),
        milestoneId: null,
      })),
      sessions: new Map(
        ['0.05', '0.05', '0.005'].map((costUsd, i) => {
          const sessionId = testId<SessionId>(`of-${tasks[i]}`);
          const spent = { attendedSeconds: 0, tokens: 1, costUsd, unpricedTokens: 0 };
          return [sessionId, { sessionId, projectId: PROJECT, ...spent }];
        }),
      ),
    });
    expect(report.completed).toBe(3);
    expect(report.costPerCompleted).toEqual({ costUsd: '0.035', reason: null });
    expect(report.projects[0]).toMatchObject({ costUsd: '0.105', costPerCompletedUsd: '0.035' });
  });

  it('counts only the project asked for, by where the task was filed when it happened', () => {
    const events = new Map([
      [
        'task-1',
        [
          event('created', 0),
          event('completed', 5, { from: 'todo' }, { projectId: testId('other') }),
        ],
      ],
    ]);
    const report = workReport({ ...base, projectId: PROJECT, events, sessions: new Map() });
    expect([report.created, report.completed]).toEqual([1, 0]);
  });

  // Reading the project off the day's last event gave a spell left in one project to the project the task moved to later that day.
  it('files a spell under the project the task was in when it left the column', () => {
    const events = new Map([
      [
        'task-1',
        [
          event('created', 0),
          event('status_changed', 3, { from: 'todo', to: 'doing' }),
          event('reassigned', 5, {}, { projectId: testId('other') }),
        ],
      ],
    ]);
    const todoOf = (projectId: ProjectId) =>
      workReport({ ...base, projectId, events, sessions: new Map() }).stages[0]?.todo;
    expect(todoOf(PROJECT)).toBe(3);
    expect(todoOf(testId('other'))).toBeNull();
  });
});
