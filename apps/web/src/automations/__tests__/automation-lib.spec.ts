import {
  type AutomationTrigger,
  daysText,
  HostEntity,
  nextRunText,
  ProjectEntity,
  runState,
  scheduleText,
} from '@oppenheimer/frontend-consumer';
import { automationEntity } from '@oppenheimer/frontend-consumer/testing';
import { dayOffset } from '@oppenheimer/frontend-web';
import { describe, expect, it } from 'vitest';
import { echoTranslator } from '@/__tests__/support/echo-translator';
import {
  AUTOMATION_AGENTS,
  draftOf,
  emptyDraft,
  fitCards,
  githubCard,
  placePatch,
  scheduleCard,
  toCreateInput,
  toUpdateInput,
  whereGap,
  withFrequency,
} from '../dialogs/automation-editor-dialog/lib/automation-draft';
import { sidebarMeta } from '../lib/automation-view';
import { localDate } from '../lib/time';
import { automationTriggerText } from '../lib/trigger-text';

/**
 * The editor's draft, the words a trigger reads as, and what a row prints.
 * All pure: `now` and the zone are handed in, so none of this reads a clock.
 */

// Key plus arguments, so an assertion reads which string and with what.
const t = echoTranslator((key, args) => (args ? `${key}${JSON.stringify(args)}` : key));

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const NOW = Date.UTC(2026, 8, 28, 10, 0); // Mon 28 Sep 2026, 10:00Z

function host(id: string): HostEntity {
  return new HostEntity(id, id, true, null, null, null, null, null, new Date(NOW));
}

function project({ id, defaultHostId = null }: { id: string; defaultHostId?: string | null }) {
  const repository = {
    id: `${id}-r`,
    installationId: 'i-1',
    githubRepoId: '101',
    fullName: 'acme/mobile',
    isDefault: true,
    baseBranch: 'main',
  };
  const name = id;
  const slug = id;
  const isUnassigned = false;
  const defaultAgent = 'codex';
  const createdAt = new Date(NOW);
  return new ProjectEntity(
    id,
    name,
    slug,
    isUnassigned,
    defaultHostId,
    defaultAgent,
    [repository],
    createdAt,
    createdAt,
  );
}

function automation(
  overrides: Partial<{
    status: 'active' | 'paused' | 'running';
    nextRunAt: Date | null;
    triggers: AutomationTrigger[];
    runCount: number;
  }> = {},
) {
  return automationEntity({
    id: 'a-1',
    projectId: 'p-1',
    name: 'Nightly audit',
    status: overrides.status ?? 'active',
    pausedAt: overrides.status === 'paused' ? new Date(NOW) : null,
    nextRunAt: overrides.nextRunAt === undefined ? new Date(NOW + 3_600_000) : overrides.nextRunAt,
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
      repositories: [{ installationId: 'i-1', githubRepoId: '101', fullName: 'acme/mobile' }],
      createdAt: new Date(NOW),
    },
    triggers: overrides.triggers ?? [
      {
        source: 'schedule',
        id: 't-1',
        frequency: 'daily',
        hour: 9,
        minute: 0,
        timezone: zone,
        nextFireAt: null,
      },
    ],
    version: 3,
    runCount: overrides.runCount ?? 0,
    createdAt: new Date(NOW),
    updatedAt: new Date(NOW),
  });
}

describe('time', () => {
  it('reads local days in a zone, across midnight', () => {
    // 23:30Z on the 27th is already the 28th in Madrid.
    const late = Date.UTC(2026, 8, 27, 23, 30);
    expect(localDate(late, 'Europe/Madrid')).toBe('2026-09-28');
    expect(localDate(late, 'UTC')).toBe('2026-09-27');
    expect(dayOffset(late + 3_600_000, late, 'UTC')).toBe(1);
  });
});

describe('trigger words', () => {
  it('says a schedule as a person would', () => {
    const rule = { frequency: 'weekly' as const, hour: 9, minute: 0, days: [1, 3], timezone: zone };
    expect(scheduleText(rule, 'en', t)).toBe(
      'automations.trigger.weekly{"days":"Mon, Wed","time":"09:00"}',
    );
    expect(daysText([5, 1, 2, 3, 4], 'en', t)).toBe('automations.trigger.monFri');
    expect(daysText([0, 6], 'en', t)).toBe('automations.trigger.weekend');
  });

  it('names a zone that is not the viewer’s after the time', () => {
    const elsewhere = zone === 'Asia/Tokyo' ? 'Europe/Madrid' : 'Asia/Tokyo';
    const text = scheduleText(
      { frequency: 'daily', hour: 9, minute: 0, timezone: elsewhere },
      'en',
      t,
    );
    expect(text).toMatch(/"time":"09:00 \S+"/);
  });

  it('says a cron schedule in words, never its fields', () => {
    const cron = (expression: string) =>
      scheduleText({ frequency: 'cron', hour: 0, minute: 0, expression, timezone: zone }, 'en', t);
    const text = cron('0 9,13,18 * * 1-5');
    expect(text).toBe(
      'automations.cron.sentence{"time":"automations.cron.at{\\"times\\":\\"09:00, 13:00, and 18:00\\"}","day":"automations.trigger.monFri"}',
    );
    expect(cron('0 10 * * 2#2')).toContain(
      'automations.cron.nthWeekday{\\"nth\\":\\"automations.cron.ordinal.2\\",\\"day\\":\\"Tuesday\\"}',
    );
    expect(cron('not cron')).toBe('automations.cron.custom');
  });

  it('prints the first trigger and how many more there are', () => {
    const [first] = automation().triggers;
    const two = automation({
      triggers: [
        first as AutomationTrigger,
        {
          source: 'github',
          id: 't-2',
          event: 'pr_opened',
          repositories: ['101'],
          filter: { op: 'any' },
        },
      ],
    });
    expect(automationTriggerText(two, 'en', t)).toBe(
      'automations.trigger.more{"summary":"automations.trigger.daily{\\"time\\":\\"09:00\\"}","count":1}',
    );
    expect(automationTriggerText(automation({ triggers: [] }), 'en', t)).toBe(
      'automations.trigger.manual',
    );
  });
});

describe('rows', () => {
  it('reads the next run, a dash while paused, and the next event for a listener', () => {
    expect(nextRunText(automation({ status: 'paused' }), NOW, 'en', t)).toBe(
      'automations.next.none',
    );
    const listener = automation({
      nextRunAt: null,
      triggers: [
        { source: 'github', id: 'g', event: 'push', repositories: ['101'], filter: { op: 'any' } },
      ],
    });
    expect(nextRunText(listener, NOW, 'en', t)).toBe('automations.next.onEvent');
  });

  it('gives the sidebar its one word', () => {
    expect(sidebarMeta(automation({ status: 'running' }), NOW, t)).toBe(
      'automations.sidebar.running',
    );
    expect(sidebarMeta(automation(), NOW, t)).toBe(
      'automations.next.in{"time":"common.relative.hour{\\"count\\":1}"}',
    );
    expect(sidebarMeta(automation({ nextRunAt: null, runCount: 12 }), NOW, t)).toBe('12');
  });

  it('draws a run with the three glyphs it has', () => {
    expect(runState('queued')).toBe('running');
    expect(runState('expired')).toBe('failed');
    expect(runState('completed')).toBe('completed');
  });
});

describe('the draft', () => {
  it('keeps only the fields a frequency reads, and keeps the time', () => {
    const card = scheduleCard('weekly', NOW, 'UTC');
    expect(card).toMatchObject({ frequency: 'weekly', hour: 9, minute: 0, days: [1] });
    const monthly = withFrequency({ ...card, hour: 7 }, 'monthly', NOW);
    expect(monthly).toMatchObject({ frequency: 'monthly', hour: 7, dayOfMonth: 1 });
    expect('days' in monthly).toBe(false);
    expect(withFrequency(card, 'once', NOW).date).toBe('2026-09-29');
  });

  // Tomorrow is a calendar day, not 24 hours: a 23-hour day skipped one, a 25-hour day stayed put.
  it.each([
    ['an ordinary day', 'UTC', '2026-09-28T10:00:00Z', '2026-09-29'],
    [
      'the night before clocks go forward',
      'America/New_York',
      '2026-03-08T04:30:00Z',
      '2026-03-08',
    ],
    ['the morning clocks go back', 'America/New_York', '2026-11-01T04:15:00Z', '2026-11-02'],
    ['a month’s end', 'UTC', '2026-04-30T12:00:00Z', '2026-05-01'],
    ['a year’s end', 'UTC', '2026-12-31T12:00:00Z', '2027-01-01'],
    ['a zone already on the next day', 'Asia/Tokyo', '2026-12-31T16:00:00Z', '2027-01-02'],
  ])('starts a one-time schedule on the zone’s next day: %s', (_case, zone, at, date) => {
    expect(scheduleCard('once', Date.parse(at), zone).date).toBe(date);
  });

  it('starts a GitHub card on its event’s default filter, on every repository', () => {
    expect(githubCard('pr_opened', [101, 202])).toMatchObject({
      repositories: [101, 202],
      filter: { op: 'equals', value: 'main' },
    });
    expect(githubCard('issue_opened', [101]).filter).toEqual({ op: 'any' });
  });

  it('keeps each card inside the automation’s repositories', () => {
    const narrowed = { ...githubCard('push', [101]), onAll: false };
    expect(fitCards([narrowed], [303])[0]).toMatchObject({ repositories: [303] });
    // A card added before any repository was picked follows the picks one at a time.
    const pending = fitCards(fitCards([githubCard('push', [])], [101]), [101, 202]);
    expect(pending[0]).toMatchObject({ repositories: [101, 202] });
    // A narrowed card stays narrowed, even after the set shrinks to its own
    // repository and grows back.
    const shrunk = fitCards([narrowed], [101]);
    expect(fitCards(shrunk, [101, 202])[0]).toMatchObject({ repositories: [101] });
    // Whether it follows the set is the editor's: the request never carries it.
    const draft = { ...draftOf(automation()), triggers: [githubCard('push', [101])] };
    expect(toCreateInput(draft, { name: 'x', prompt: 'y' })?.triggers[0]).not.toHaveProperty(
      'onAll',
    );
  });

  it('round-trips an automation into the requests the API takes', () => {
    const draft = draftOf(automation());
    const task = { name: 'Nightly audit', prompt: 'Audit.' };
    expect(toCreateInput(draft, task)).toMatchObject({
      projectId: 'p-1',
      hostId: 'h-1',
      repositories: [{ installationId: 'i-1', githubRepoId: 101 }],
      triggers: [{ source: 'schedule', frequency: 'daily', hour: 9 }],
    });
    expect(toCreateInput(draft, task)?.triggers[0]).not.toHaveProperty('key');
    // An edit sends the version it loaded, and no model clears the one it had.
    expect(toUpdateInput(draft, task, 3)).toMatchObject({ version: 3, launch: {} });
  });

  it('prefills a new automation from the project it was opened for, with no repository picked', () => {
    const projects = [project({ id: 'p-1' }), project({ id: 'p-2', defaultHostId: 'h-2' })];

    expect(emptyDraft(projects, [host('h-9')], 'p-2')).toMatchObject({
      projectId: 'p-2',
      hostId: 'h-2',
      agent: 'codex',
      repositoryKeys: [],
    });
    // Opened from no project, it guesses none.
    expect(emptyDraft(projects, [host('h-9')], undefined).projectId).toBeNull();
  });

  // The API saves an automation only for an agent with permission levels that
  // takes its task at launch (`automationAgentSupported`): offering Pi, which
  // has no levels, or Muse, which takes no task, would fail every save.
  it('offers only the agents the API will save an automation for', () => {
    expect(AUTOMATION_AGENTS).toContain('omp');
    expect(AUTOMATION_AGENTS).not.toContain('pi');
    expect(AUTOMATION_AGENTS).not.toContain('muse');
    expect(AUTOMATION_AGENTS).not.toContain('shell');
  });

  it('takes the first host there is for a project with no default host', () => {
    expect(emptyDraft([project({ id: 'p-1' })], [host('h-9')], 'p-1').hostId).toBe('h-9');
  });

  it('runs at a vendor with its own agent and no host, and comes back to the host it left', () => {
    const draft = draftOf(automation());
    const atCursor = { ...draft, ...placePatch(draft, 'cursor', 'h-9') };
    expect(atCursor).toMatchObject({ place: 'cursor', agent: 'cursor', hostId: null });
    expect(whereGap(atCursor)).toBeNull();
    expect(toCreateInput(atCursor, { name: 'x', prompt: 'y' })).toMatchObject({
      place: 'cursor',
      hostId: null,
      agent: 'cursor',
    });
    // Back on a host, the vendor's agent gives way and a host is picked again.
    expect(placePatch(atCursor, 'host', 'h-9')).toMatchObject({
      place: 'host',
      agent: 'claude-code',
      hostId: 'h-9',
    });
  });

  it('runs Claude Code in Claude Code’s cloud, dropping another agent’s model', () => {
    const draft = { ...draftOf(automation()), agent: 'codex' as const, model: 'gpt-5' };
    expect(placePatch(draft, 'claude-cloud', null)).toEqual({
      place: 'claude-cloud',
      agent: 'claude-code',
      hostId: 'h-1',
      model: null,
    });
  });

  it('opens with nothing to send when there is no project', () => {
    const empty = emptyDraft([], [], undefined);
    expect(empty).toMatchObject({ projectId: null, hostId: null, agent: 'claude-code' });
    expect(toCreateInput(empty, { name: 'x', prompt: 'y' })).toBeNull();
  });
});
