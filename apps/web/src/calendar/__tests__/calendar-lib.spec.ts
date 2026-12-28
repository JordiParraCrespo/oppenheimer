import { type AutomationTrigger, CalendarEventEntity } from '@oppenheimer/frontend-consumer';
import { automationEntity } from '@oppenheimer/frontend-consumer/testing';
import { projectIdsOfSlugs } from '@oppenheimer/frontend-web';
import { describe, expect, it } from 'vitest';
import {
  calendarSearchSchema,
  hiddenLayers,
  inProjects,
  inScope,
  offParamOf,
  shownLayers,
  shownStatuses,
  statusParamOf,
  toggleLayer,
} from '../lib/calendar-search';
import { automationItems, eventItems, toEntry } from '../screens/calendar/lib/calendar-items';

/** The rule is set in the reader's own zone, so its wall-clock time is the grid's. */
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

function schedule(
  id: string | null,
  frequency: 'daily' | 'hourly' | 'weekly',
  days?: number[],
): AutomationTrigger {
  return {
    source: 'schedule',
    id,
    frequency,
    hour: 9,
    minute: 30,
    days,
    timezone: zone,
    nextFireAt: null,
  };
}

function automation(
  status: 'active' | 'paused',
  frequency: 'daily' | 'hourly' | 'weekly',
  days?: number[],
  triggers: AutomationTrigger[] = [schedule('t-1', frequency, days)],
) {
  return automationEntity({
    id: 'a-1',
    projectId: 'p-1',
    name: 'Nightly audit',
    status,
    revision: {
      id: 'r-1',
      number: 1,
      place: 'host',
      hostId: 'h-1',
      agent: 'claude-code',
      model: null,
      permission: 'auto',
      effort: null,
      prompt: 'Audit.',
      repositories: [],
      createdAt: new Date('2026-10-01T00:00:00Z'),
    },
    triggers,
    version: 3,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date('2026-10-01T00:00:00Z'),
  });
}

describe('the layers in the address', () => {
  it('is a bare URL with every layer on, and lists only the ones switched off', () => {
    expect(toggleLayer(undefined, 'google')).toBe('google');
    expect(toggleLayer('google', 'tasks')).toBe('google,tasks');
    expect(toggleLayer('google', 'google')).toBeUndefined();
    expect([...hiddenLayers('tasks,nonsense')]).toEqual(['tasks']);
  });

  it('reads a month it cannot use as this month', () => {
    expect(calendarSearchSchema.parse({ month: '2026-13' }).month).toBeUndefined();
    expect(calendarSearchSchema.parse({ month: '2026-10' }).month).toBe('2026-10');
  });
});

describe('the Project filter', () => {
  const projects = [
    { id: 'p-1', slug: 'web', isUnassigned: false },
    { id: 'p-2', slug: 'billing', isUnassigned: false },
    { id: 'p-0', slug: 'x-unassigned', isUnassigned: true },
  ];

  it('keeps only the picked projects’ tasks and runs, and all of them with none picked', () => {
    const ids = projectIdsOfSlugs(['web', 'unassigned'], projects);
    expect(ids).toEqual(['p-1', 'p-0']);
    const rows = [{ projectId: 'p-1' }, { projectId: 'p-2' }, { projectId: 'p-0' }];
    expect(inProjects(rows, ids)).toEqual([{ projectId: 'p-1' }, { projectId: 'p-0' }]);
    expect(inProjects(rows, projectIdsOfSlugs([], projects))).toBe(rows);
  });

  it('narrows a link to a project that no longer exists to nothing, not to everything', () => {
    expect(inProjects([{ projectId: 'p-1' }], projectIdsOfSlugs(['gone'], projects))).toEqual([]);
  });
});

describe('the Kind, Status and Added by filters', () => {
  it('reads Kind off the same `off` the sidebar toggles, a bare URL when every kind shows', () => {
    expect(shownLayers(undefined)).toEqual([]);
    expect(shownLayers('automations')).toEqual(['google', 'events', 'tasks']);
    expect(offParamOf(['tasks'])).toBe('google,events,automations');
    expect(offParamOf(['google', 'events', 'tasks', 'automations'])).toBeUndefined();
    expect(offParamOf([])).toBeUndefined();
  });

  it('keeps statuses in the board’s order, and every status is no key', () => {
    expect(shownStatuses('done,todo,nonsense')).toEqual(['todo', 'done']);
    expect(statusParamOf(['done', 'todo'])).toBe('todo,done');
    expect(statusParamOf(['todo', 'doing', 'review', 'done'])).toBeUndefined();
  });

  it('narrows tasks by project, status and who added them, all at once', () => {
    const tasks = [
      { id: 'a', projectId: 'p-1', status: 'done', origin: 'person' },
      { id: 'b', projectId: 'p-1', status: 'todo', origin: 'agent' },
      { id: 'c', projectId: 'p-2', status: 'todo', origin: 'person' },
    ] as const;
    const ids = (scope: Parameters<typeof inScope>[1]) => inScope(tasks, scope).map((t) => t.id);
    expect(ids({ statuses: [] })).toEqual(['a', 'b', 'c']);
    // Hiding done tasks: the struck-through ones leave the calendar.
    expect(ids({ statuses: ['todo', 'doing', 'review'] })).toEqual(['b', 'c']);
    expect(ids({ statuses: [], origin: 'agent' })).toEqual(['b']);
    expect(ids({ statuses: ['todo'], projectIds: ['p-1'] })).toEqual(['b']);
  });
});

describe('automation runs on the month', () => {
  it('places each run of a schedule on its day at its time', () => {
    const items = automationItems([automation('active', 'daily')], '2026-10-05', '2026-10-07');
    expect(items.map((item) => [item.day, item.time])).toEqual([
      ['2026-10-05', '09:30'],
      ['2026-10-06', '09:30'],
      ['2026-10-07', '09:30'],
    ]);
  });

  it('keeps to the rule’s days, and leaves off a paused automation and an hourly rule', () => {
    // 2026-10-05 is a Monday; 1 = Monday in the rule's vocabulary.
    expect(
      automationItems([automation('active', 'weekly', [1])], '2026-10-01', '2026-10-14').map(
        (i) => i.day,
      ),
    ).toEqual(['2026-10-05', '2026-10-12']);
    expect(automationItems([automation('paused', 'daily')], '2026-10-05', '2026-10-07')).toEqual(
      [],
    );
    expect(automationItems([automation('active', 'hourly')], '2026-10-05', '2026-10-07')).toEqual(
      [],
    );
  });
});

describe('two schedules of one automation that fall at one time', () => {
  // Both fire on Monday 2026-10-05 at 09:30; only the daily one on the 6th.
  // One key for both dropped a run from the map a click and React's lists read.
  const runs = (ids: [string | null, string | null], reversed = false) => {
    const triggers = [schedule(ids[0], 'daily'), schedule(ids[1], 'weekly', [1])];
    if (reversed) triggers.reverse();
    return automationItems(
      [automation('active', 'daily', undefined, triggers)],
      '2026-10-05',
      '2026-10-06',
    );
  };

  it('draws each as its own entry, and each opens the automation', () => {
    const items = runs(['t-1', 't-2']);
    expect(items.map((item) => item.day).sort()).toEqual([
      '2026-10-05',
      '2026-10-05',
      '2026-10-06',
    ]);
    expect(new Set(items.map((item) => toEntry(item).id)).size).toBe(3);
    expect(items.map((item) => item.id)).toEqual(['a-1', 'a-1', 'a-1']);
  });

  it('keeps each entry’s id when the triggers are listed in another order', () => {
    const ids = (reversed: boolean) =>
      runs(['t-1', 't-2'], reversed)
        .map((item) => item.key)
        .sort();
    expect(new Set(ids(false)).size).toBe(3);
    expect(ids(true)).toEqual(ids(false));
  });

  it('tells apart triggers that carry no id, the same way on every read', () => {
    const keys = runs([null, null]).map((item) => item.key);
    expect(new Set(keys).size).toBe(3);
    expect(runs([null, null]).map((item) => item.key)).toEqual(keys);
  });
});

describe('an item on the month', () => {
  it('lets personal events and tasks be dragged to another day, and not Google’s or a run', () => {
    const event = new CalendarEventEntity(
      'e-1',
      'personal',
      'Review',
      '',
      '2026-10-05',
      false,
      '10:00',
      '11:00',
      true,
      null,
    );
    const google = new CalendarEventEntity(
      'g-1',
      'google',
      'Standup',
      '',
      '2026-10-05',
      false,
      '09:00',
      '09:15',
      true,
      'https://calendar.google.com/x',
    );
    const [mine] = eventItems([event], 'events').map(toEntry);
    const [theirs] = eventItems([google], 'google').map(toEntry);
    expect(mine).toMatchObject({
      kind: 'event',
      date: '2026-10-05',
      time: '10:00',
      draggable: true,
      tip: 'Review · 10:00–11:00',
    });
    expect(theirs).toMatchObject({ kind: 'event', draggable: false });
    const [run] = automationItems([automation('active', 'daily')], '2026-10-05', '2026-10-05').map(
      toEntry,
    );
    expect(run).toMatchObject({ kind: 'automation', draggable: false });
  });
});
