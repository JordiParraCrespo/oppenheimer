import {
  type AutomationTrigger,
  daysText,
  nextRunText,
  runState,
  scheduleText,
} from '@oppenheimer/frontend-consumer';
import { automationEntity } from '@oppenheimer/frontend-consumer/testing';
import { describe, expect, it } from 'vitest';
import { echoTranslator } from '@/__tests__/support/echo-translator';
import { sidebarMeta } from '../lib/automation-view';
import { automationTriggerText } from '../lib/trigger-text';

/**
 * The words a trigger reads as, and what a row prints.
 * All pure: `now` and the zone are handed in, so none of this reads a clock.
 */

// Key plus arguments, so an assertion reads which string and with what.
const t = echoTranslator((key, args) => (args ? `${key}${JSON.stringify(args)}` : key));

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const NOW = Date.UTC(2026, 8, 28, 10, 0); // Mon 28 Sep 2026, 10:00Z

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
