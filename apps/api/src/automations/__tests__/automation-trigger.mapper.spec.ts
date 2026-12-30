import { describe, expect, it } from 'vitest';
import { AutomationTriggerMapper, storedTrack } from '../database/automation-trigger.mapper';
import { NEXT, sessionAutomation, triggerRow, triggers } from './automation-rows.spec-support';

/**
 * A trigger between its row and its props. What breaks it: a stored config
 * this build cannot read failing somebody's list or watching more than was
 * saved, or a config stored without its zone or next slot. What it answers on
 * the wire is `automation.mapper.spec.ts`'s, inside its automation.
 */

describe('a stored mail track', () => {
  it('is read trimmed, without what the schema does not know, three days back by default', () => {
    expect(
      storedTrack({ keyAfter: ' Parcel ', states: ['shipped', ' delivered '], legacy: true }),
    ).toStrictEqual({ keyAfter: 'Parcel', states: ['shipped', 'delivered'], reconcileDays: 3 });
  });

  it.each([
    ['absent', undefined],
    ['null', null],
    ['a string', 'Parcel'],
    ['without its key', { states: ['shipped'] }],
    ['without a state', { keyAfter: 'Parcel', states: [] }],
    ['with a window of no days', { keyAfter: 'Parcel', states: ['shipped'], reconcileDays: 0 }],
  ])('is none when it is %s', (_what, stored) => {
    expect(storedTrack(stored)).toBeNull();
  });
});

describe('a trigger read from its row', () => {
  it('reads back every source as it was stored', () => {
    for (const trigger of Object.values(triggers())) {
      const row = triggerRow(trigger.source, JSON.parse(JSON.stringify(trigger.config)), {
        id: trigger.id,
        position: trigger.position,
        eventType: trigger.eventType,
        timezone: trigger.timezone,
        nextFireAt: trigger.nextFireAt,
      });
      expect(AutomationTriggerMapper.toDomain(row)).toStrictEqual(trigger);
    }
  });

  it('keeps a schedule’s day, date or expression only when it is one', () => {
    const configOf = (config: Record<string, unknown>) =>
      AutomationTriggerMapper.toDomain(triggerRow('schedule', config)).config;
    expect(
      configOf({ frequency: 'monthly', hour: 7, minute: 5, dayOfMonth: 3, date: 4 }),
    ).toStrictEqual({ frequency: 'monthly', hour: 7, minute: 5, dayOfMonth: 3 });
    expect(configOf({ frequency: 'once', hour: 7, minute: 5, date: '2026-12-24' })).toStrictEqual({
      frequency: 'once',
      hour: 7,
      minute: 5,
      date: '2026-12-24',
    });
    expect(
      configOf({ frequency: 'cron', hour: 0, minute: 0, expression: '0 9 * * 1' }),
    ).toStrictEqual({ frequency: 'cron', hour: 0, minute: 0, expression: '0 9 * * 1' });
  });

  it.each([
    ['schedule', { frequency: 'daily', hour: 9, minute: 0 }],
    ['webhook', {}],
    ['gmail', { connectionId: '', filter: { op: 'any' }, track: null }],
    ['slack', { accountId: '', channels: [], filter: { op: 'any' }, threadReplies: false }],
    ['github', { repositories: [], filter: { op: 'any' } }],
  ])('reads a %s config it cannot read as one that names nothing', (source, config) => {
    const row = triggerRow(source, {
      frequency: 'fortnightly',
      repositories: 'acme/atlas',
      channels: 'C1',
      threadReplies: 'yes',
      track: 'Parcel',
      filter: { op: 'equals', value: 7 },
    });
    expect(AutomationTriggerMapper.toDomain(row).config).toStrictEqual(config);
  });

  it('reads a schedule with no zone in UTC, and a source it does not know as GitHub’s', () => {
    expect(AutomationTriggerMapper.toDomain(triggerRow('schedule', {}))).toMatchObject({
      timezone: 'UTC',
    });
    expect(AutomationTriggerMapper.toDomain(triggerRow('carrier-pigeon', {}))).toMatchObject({
      source: 'github',
      eventType: 'stored_event',
    });
  });
});

describe('a trigger written to its row', () => {
  it('stores a trigger’s config whole, with its zone and next slot as columns', () => {
    expect(
      AutomationTriggerMapper.toRecord(sessionAutomation(), triggers().schedule),
    ).toStrictEqual({
      id: 't-schedule',
      organizationId: 'org-1',
      automationId: 'automation-1',
      position: 0,
      source: 'schedule',
      eventType: 'schedule',
      config: { frequency: 'weekly', hour: 9, minute: 30, days: [1, 5] },
      timezone: 'Europe/Madrid',
      nextFireAt: NEXT,
    });
  });
});
