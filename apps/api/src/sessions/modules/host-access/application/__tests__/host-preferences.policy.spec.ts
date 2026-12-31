/**
 * What the console is told about a host's preferences, from what the link
 * came back with. What breaks if this regresses: a runner that answered
 * without `preferences` (it did not take them) read as a host with every
 * setting at its default, or a refusal losing the runner's own code.
 */
import type { HostId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../../__tests__/ids.spec-support';
import type { HostSettings } from '../../../../../hosts/application/settings/host-settings.port';
import { preferencesOrThrow } from '../host-preferences.policy';

const HOST = testId<HostId>('host-1');
const switches: HostSettings = {
  browser: 'off',
  computer: 'off',
  execMode: 'off',
  execAllow: [],
};
const preferences: NonNullable<HostSettings['preferences']> = {
  idleStop: 'default',
  agentUpdates: 'default',
  whatsapp: 'default',
  telegram: 'default',
  deviceScreenWidth: 'default',
  releaseChannel: 'stable',
  pinned: [],
  restarting: false,
};

describe('preferencesOrThrow', () => {
  it('answers the preferences the host sent', () => {
    expect(
      preferencesOrThrow({ kind: 'set', settings: { ...switches, preferences } }, HOST),
    ).toEqual(preferences);
  });

  it('reads an answer without preferences as a runner too old, never as defaults', () => {
    expect(() => preferencesOrThrow({ kind: 'set', settings: { ...switches } }, HOST)).toThrow(
      expect.objectContaining({ code: 'SESSIONS_062' }),
    );
  });

  it('names each other outcome with its own code, and keeps the runner’s', () => {
    expect(() => preferencesOrThrow({ kind: 'host_offline' }, HOST)).toThrow(
      expect.objectContaining({ code: 'SESSIONS_061' }),
    );
    expect(() => preferencesOrThrow({ kind: 'not_supported' }, HOST)).toThrow(
      expect.objectContaining({ code: 'SESSIONS_062' }),
    );
    expect(() => preferencesOrThrow({ kind: 'timed_out' }, HOST)).toThrow(
      expect.objectContaining({ code: 'SESSIONS_063' }),
    );
    expect(() =>
      preferencesOrThrow({ kind: 'failed', code: 'RUNNER_001', detail: 'idle stop: nope' }, HOST),
    ).toThrow(
      expect.objectContaining({
        code: 'SESSIONS_064',
        extensions: expect.objectContaining({ upstreamCode: 'RUNNER_001' }),
      }),
    );
  });
});
