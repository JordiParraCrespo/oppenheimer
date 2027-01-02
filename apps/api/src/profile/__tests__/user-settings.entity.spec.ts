import { DEFAULT_USER_SETTINGS } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { ClaudeRemoteControlChangedDomainEvent } from '../domain/events/claude-remote-control-changed.domain-event';
import {
  type ReplaceableUserSettings,
  UserSettingsEntity,
  type UserSettingsProps,
} from '../domain/user-settings.entity';

const NOW = new Date('2027-01-01T12:00:00.000Z');

const SAVED: ReplaceableUserSettings = {
  theme: 'dark',
  locale: 'en',
  density: 'compact',
  weeklyDigest: false,
  productUpdates: true,
};

const refused = expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' });

describe('UserSettingsEntity', () => {
  it('is keyed by the user id', () => {
    const settings = UserSettingsEntity.createDefault(testId('user-uuid'));
    expect(settings.id).toBe('user-uuid');
    expect(settings.userId).toBe('user-uuid');
  });

  it('starts from the shared defaults', () => {
    const settings = UserSettingsEntity.createDefault(testId('user-uuid'));

    expect(settings.theme).toBe(DEFAULT_USER_SETTINGS.theme);
    expect(settings.locale).toBe(DEFAULT_USER_SETTINGS.locale);
    expect(settings.density).toBe(DEFAULT_USER_SETTINGS.density);
    expect(settings.weeklyDigest).toBe(DEFAULT_USER_SETTINGS.weeklyDigest);
    expect(settings.productUpdates).toBe(DEFAULT_USER_SETTINGS.productUpdates);
  });

  it('does not share its props with the defaults object', () => {
    // Holding the object itself would let one user's first save mutate the
    // module-level defaults, silently changing what every later account starts
    // with.
    const settings = UserSettingsEntity.createDefault(testId('user-uuid'));
    settings.update(SAVED, NOW);

    expect(DEFAULT_USER_SETTINGS.theme).toBe('system');
    expect(UserSettingsEntity.createDefault(testId('other')).theme).toBe('system');
  });

  it('replaces every preference on update', () => {
    const settings = UserSettingsEntity.createDefault(testId('user-uuid'));
    settings.update(SAVED, NOW);

    expect(settings.theme).toBe('dark');
    expect(settings.locale).toBe('en');
    expect(settings.density).toBe('compact');
    expect(settings.weeklyDigest).toBe(false);
    expect(settings.productUpdates).toBe(true);
  });

  it.each<[string, (settings: UserSettingsEntity) => void]>([
    ['the preferences', (settings) => settings.update(SAVED, NOW)],
    ['the idle threshold', (settings) => settings.setAttentionIdleSeconds(300, NOW)],
    ['the Remote Control switch', (settings) => settings.setClaudeRemoteControl(true, NOW)],
  ])('dates a change of %s by the instant it is told', (_what, change) => {
    const settings = UserSettingsEntity.create({
      id: testId('user-uuid'),
      createdAt: new Date('2020-01-01'),
      updatedAt: new Date('2020-01-01'),
      props: { ...DEFAULT_USER_SETTINGS, claudeRemoteControl: false, attentionIdleSeconds: 60 },
    });

    change(settings);

    expect(settings.updatedAt).toEqual(NOW);
  });

  it.each([
    ['theme', { ...SAVED, theme: 'solarized' }],
    ['locale', { ...SAVED, locale: 'fr' }],
    ['density', { ...SAVED, density: 'cosy' }],
  ])('rejects an unknown %s', (_field, props) => {
    const settings = UserSettingsEntity.createDefault(testId('user-uuid'));

    expect(() => settings.update(props as UserSettingsProps, NOW)).toThrow(refused);
  });

  it('rejects an unknown value coming back out of the database', () => {
    expect(() =>
      UserSettingsEntity.create({
        id: testId('user-uuid'),
        props: {
          ...SAVED,
          claudeRemoteControl: false,
          attentionIdleSeconds: 60,
          // A value the type forbids, which is what a stale row can still hold.
          theme: 'neon' as never,
        },
      }),
    ).toThrow(refused);
  });

  // The idle threshold is a person's own: a minute until they set it, kept
  // through a replace of the preferences, and refused outside 15 to 600
  // seconds, so a hand-edited row cannot make every minute attended.
  it('keeps the idle threshold through a replace and refuses one out of range', () => {
    const settings = UserSettingsEntity.createDefault(testId('user-uuid'));
    expect(settings.attentionIdleSeconds).toBe(60);

    settings.setAttentionIdleSeconds(300, NOW);
    settings.update(SAVED, NOW);
    expect(settings.attentionIdleSeconds).toBe(300);

    expect(() => settings.setAttentionIdleSeconds(14, NOW)).toThrow(refused);
    expect(() => settings.setAttentionIdleSeconds(601, NOW)).toThrow(refused);
  });

  // "Show sessions in the Claude app" is off for every account until it is
  // turned on, and the preferences' replace never touches it: a settings pane
  // that saves the theme must not turn the person's hosts' Remote Control off.
  it('starts with Remote Control off and keeps it through a replace of the preferences', () => {
    const settings = UserSettingsEntity.createDefault(testId('user-uuid'));
    expect(settings.claudeRemoteControl).toBe(false);

    settings.setClaudeRemoteControl(true, NOW);
    settings.update(SAVED, NOW);

    expect(settings.claudeRemoteControl).toBe(true);
  });

  // The hosts follow the event: a change raises one, a save of the value the
  // switch already has raises none, so no host is asked again for nothing.
  it('raises the change for the hosts only when the switch moves', () => {
    const settings = UserSettingsEntity.createDefault(testId('user-uuid'));

    settings.setClaudeRemoteControl(false, NOW);
    expect(settings.domainEvents).toEqual([]);

    settings.setClaudeRemoteControl(true, NOW);
    expect(settings.domainEvents).toHaveLength(1);
    expect(settings.domainEvents[0]).toBeInstanceOf(ClaudeRemoteControlChangedDomainEvent);
    expect(settings.domainEvents[0]).toMatchObject({ aggregateId: 'user-uuid', enabled: true });
  });
});
