import type { HostId, HostPreferencesDto } from '@oppenheimer/shared';
import type { HostSettingsOutcome } from '../../../../hosts/application/settings/host-settings.port';
import {
  SessionHostPreferencesOfflineError,
  SessionHostPreferencesRefusedError,
  SessionHostPreferencesTimedOutError,
  SessionHostPreferencesUnsupportedError,
} from './host-access-errors.factory';

/**
 * The preferences a host answered with, or the problem for why there are
 * none. A runner that answered `host.settings` without `preferences` did not
 * take them, which reads as too old, never as an empty answer.
 */
export function preferencesOrThrow(
  outcome: HostSettingsOutcome,
  hostId: HostId,
): HostPreferencesDto {
  switch (outcome.kind) {
    case 'set': {
      if (!outcome.settings.preferences) {
        throw new SessionHostPreferencesUnsupportedError({
          detail: `Update the runner on host ${hostId} to change its settings from here`,
        });
      }
      return outcome.settings.preferences;
    }
    case 'host_offline':
      throw new SessionHostPreferencesOfflineError({
        detail: `Host ${hostId} holds no link right now`,
      });
    case 'not_supported':
      throw new SessionHostPreferencesUnsupportedError({
        detail: `Update the runner on host ${hostId} to change its settings from here`,
      });
    case 'timed_out':
      throw new SessionHostPreferencesTimedOutError({
        detail: `Host ${hostId} did not answer about its settings in time`,
      });
    case 'failed':
      throw new SessionHostPreferencesRefusedError({
        detail: outcome.detail ?? `Host ${hostId} refused the settings`,
        extensions: { upstreamCode: outcome.code },
      });
  }
}
