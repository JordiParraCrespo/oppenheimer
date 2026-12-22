import { AppError } from '@oppenheimer/backend-core';
import type { HostPreferencesDto } from '@oppenheimer/shared';
import type { HostSettingsOutcome } from '../../hosts/application/host-settings.port';
import { SessionErrors } from '../domain/sessions.errors';

/**
 * The preferences a host answered with, or the problem for why there are
 * none. A runner that answered `host.settings` without `preferences` did not
 * take them, which reads as too old, never as an empty answer.
 */
export function preferencesOrThrow(
  outcome: HostSettingsOutcome,
  hostId: string,
): HostPreferencesDto {
  switch (outcome.kind) {
    case 'set': {
      if (!outcome.settings.preferences) {
        throw new AppError(SessionErrors.HOST_PREFERENCES_UNSUPPORTED, {
          detail: `Update the runner on host ${hostId} to change its settings from here`,
        });
      }
      return outcome.settings.preferences;
    }
    case 'host_offline':
      throw new AppError(SessionErrors.HOST_PREFERENCES_OFFLINE, {
        detail: `Host ${hostId} holds no link right now`,
      });
    case 'not_supported':
      throw new AppError(SessionErrors.HOST_PREFERENCES_UNSUPPORTED, {
        detail: `Update the runner on host ${hostId} to change its settings from here`,
      });
    case 'timed_out':
      throw new AppError(SessionErrors.HOST_PREFERENCES_TIMED_OUT, {
        detail: `Host ${hostId} did not answer about its settings in time`,
      });
    case 'failed':
      throw new AppError(SessionErrors.HOST_PREFERENCES_REFUSED, {
        detail: outcome.detail ?? `Host ${hostId} refused the settings`,
        extensions: { upstreamCode: outcome.code },
      });
  }
}
