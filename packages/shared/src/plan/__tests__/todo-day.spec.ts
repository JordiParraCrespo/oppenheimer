import { describe, expect, it } from 'vitest';
import { calendarDayIn, type TodoDayTask, todoReasonsOf } from '../todo-day.js';

/**
 * To do's day membership, the rule the console draws by and the API's SQL
 * is held to. What breaks without it: a task done late at night counted on
 * the wrong day, a past day filling with what is still open, a due date
 * turning overdue on the day it is due, or a task taken off To do coming
 * back through one of its dates.
 */

const task = (over: Partial<TodoDayTask>): TodoDayTask => ({
  status: 'todo',
  dueDate: null,
  focusDate: null,
  completedAt: null,
  offTodo: false,
  ...over,
});

const TODAY = '2026-12-19';
const MADRID = { today: TODAY, timeZone: 'Europe/Madrid' };

describe('todoReasonsOf', () => {
  it.each([
    ['due on the day', task({ dueDate: TODAY }), TODAY, ['day']],
    ['put on the day', task({ focusDate: TODAY }), TODAY, ['day']],
    [
      'its own, done on another day',
      task({ focusDate: TODAY, status: 'done', completedAt: '2026-12-01T10:00:00Z' }),
      TODAY,
      ['day'],
    ],
    ['put on an earlier day, open', task({ focusDate: '2026-12-10' }), TODAY, ['carried']],
    [
      'put on an earlier day, open, shown on a later day',
      task({ focusDate: '2026-12-10' }),
      '2026-12-24',
      ['carried'],
    ],
    ['put on today, shown tomorrow', task({ focusDate: TODAY }), '2026-12-20', ['carried']],
    [
      'put on an earlier day, open, shown on a past day',
      task({ focusDate: '2026-12-10' }),
      '2026-12-11',
      [],
    ],
    ['due before today, open', task({ dueDate: '2026-12-01' }), TODAY, ['overdue']],
    [
      'due today, shown tomorrow: not overdue until today passes it',
      task({ dueDate: TODAY }),
      '2026-12-20',
      [],
    ],
    ['due before a past day, open', task({ dueDate: '2026-12-01' }), '2026-12-11', []],
    [
      'carried and overdue: carried first',
      task({ focusDate: '2026-12-10', dueDate: '2026-12-01' }),
      TODAY,
      ['carried', 'overdue'],
    ],
    [
      'carried, done on the day',
      task({ focusDate: '2026-12-10', status: 'done', completedAt: '2026-12-19T10:00:00Z' }),
      TODAY,
      ['carried'],
    ],
    [
      'carried, done on another day',
      task({ focusDate: '2026-12-10', status: 'done', completedAt: '2026-12-11T10:00:00Z' }),
      TODAY,
      [],
    ],
    [
      'carried, done on a past day it is shown on',
      task({ focusDate: '2026-12-10', status: 'done', completedAt: '2026-12-11T10:00:00Z' }),
      '2026-12-11',
      ['carried'],
    ],
    [
      'overdue, done on the day',
      task({ dueDate: '2026-12-01', status: 'done', completedAt: '2026-12-19T10:00:00Z' }),
      TODAY,
      ['overdue'],
    ],
    [
      'due on the day after it was done: not before it',
      task({ dueDate: '2026-12-19', status: 'done', completedAt: '2026-12-18T10:00:00Z' }),
      '2026-12-18',
      [],
    ],
    ['taken off, on the day', task({ focusDate: TODAY, offTodo: true }), TODAY, []],
    ['taken off, overdue', task({ dueDate: '2026-12-01', offTodo: true }), TODAY, []],
    ['no dates', task({}), TODAY, []],
  ] as const)('%s', (_, subject, day, reasons) => {
    expect(todoReasonsOf(subject, { day, ...MADRID })).toEqual(reasons);
  });

  it('reads “done that day” in the reader’s zone, across its midnight', () => {
    // 23:30 UTC on the 19th is 00:30 on the 20th in Madrid and 18:30 on the 19th in New York.
    const late = task({
      focusDate: '2026-12-10',
      status: 'done',
      completedAt: '2026-12-19T23:30:00Z',
    });

    expect(todoReasonsOf(late, { day: TODAY, today: TODAY, timeZone: 'Europe/Madrid' })).toEqual(
      [],
    );
    expect(
      todoReasonsOf(late, { day: '2026-12-20', today: TODAY, timeZone: 'Europe/Madrid' }),
    ).toEqual(['carried']);
    expect(todoReasonsOf(late, { day: TODAY, today: TODAY, timeZone: 'America/New_York' })).toEqual(
      ['carried'],
    );
  });
});

describe('calendarDayIn', () => {
  it('names the day an instant falls on in a zone, not in UTC', () => {
    expect(calendarDayIn('2026-12-19T23:30:00Z', 'Europe/Madrid')).toBe('2026-12-20');
    expect(calendarDayIn('2026-12-19T23:30:00Z', 'UTC')).toBe('2026-12-19');
    expect(calendarDayIn(new Date('2026-12-20T04:00:00Z'), 'America/New_York')).toBe('2026-12-19');
  });
});
