import type { HostExecMode } from '@oppenheimer/shared/protocol';
import type {
  HostSettingsChange,
  HostSettingsOutcome,
} from '../../../../../hosts/application/settings/host-settings.port';
import { causeOf } from '../../../../domain/messages/bot-step-cause.policy';
import {
  type BotStepOutcome,
  failedBecause,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { cut, WORDS_ON_CARD_MAX } from '../../../../domain/tools/bot-tool-text.policy';
import { hostFailure } from '../../domain/hosts/bot-host-failure.policy';

/** A `set_host_settings` call as its words are drawn from. */
export interface HostSettingsCall {
  browser?: 'on' | 'off';
  computer?: 'on' | 'off';
  exec_mode?: HostExecMode;
  exec_allow?: readonly string[];
}

/** What the runner is sent for a call: only the fields it gives. */
export function toHostSettingsChange(call: HostSettingsCall): HostSettingsChange {
  return {
    ...(call.browser ? { browser: call.browser } : {}),
    ...(call.computer ? { computer: call.computer } : {}),
    ...(call.exec_mode ? { execMode: call.exec_mode } : {}),
    ...(call.exec_allow?.length ? { execAllow: [...call.exec_allow] } : {}),
  };
}

/** Whether the call changes anything at all. */
export function changesSomething(call: HostSettingsCall): boolean {
  return Object.keys(toHostSettingsChange(call)).length > 0;
}

/** The Needs input card's line: "On build-02: turn the browser on, allow python3". */
export function hostSettingsSummary(call: HostSettingsCall, host: string): string {
  const parts: string[] = [];
  if (call.browser) parts.push(`turn the browser for bots ${call.browser}`);
  if (call.computer) parts.push(`turn the screen for bots ${call.computer}`);
  if (call.exec_mode) parts.push(`set commands to ${call.exec_mode}`);
  if (call.exec_allow?.length)
    parts.push(`allow ${cut(call.exec_allow.join(', '), WORDS_ON_CARD_MAX)}`);
  return `On ${host}: ${parts.join(', ')}`;
}

/** How the runner ends a failure when it knows what it had written by then. */
const SAYS_WHAT_WAS_SAVED = /nothing changed|already saved/i;

/**
 * Why a change failed, for the person's chat; null when it was made. The
 * host's own words are enough when they say what was saved. Otherwise it may
 * have been: a failure reading the switches back comes after they are written.
 */
export const hostSettingsFailure = (
  outcome: HostSettingsOutcome,
  host: string,
): BotStepOutcome | null =>
  outcome.kind === 'failed' && outcome.detail && SAYS_WHAT_WAS_SAVED.test(outcome.detail)
    ? failedBecause(causeOf('hostFailed', { host, detail: outcome.detail }))
    : hostFailure(outcome, host);

/** What a `set_host_settings` call came to, in words the model reads. */
export function describeHostSettings(outcome: HostSettingsOutcome, host: string): string {
  switch (outcome.kind) {
    case 'set': {
      const { settings } = outcome;
      const allow = settings.execAllow.length > 0 ? ` (${settings.execAllow.join(', ')})` : '';
      return promptText('sessions/tools-host-settings.set', {
        host,
        browser: settings.browser,
        computer: settings.computer,
        exec: `${settings.execMode}${settings.execMode === 'allowlist' ? allow : ''}`,
      });
    }
    case 'host_offline':
      return promptText('sessions/tools-host-settings.host-offline', { host });
    case 'not_supported':
      return promptText('sessions/tools-host-settings.runner-too-old', { host });
    case 'timed_out':
      return promptText('sessions/tools-host-settings.timed-out', { host });
    case 'failed':
      return promptText('sessions/tools-host-settings.refused', {
        host,
        code: outcome.code,
        detail: outcome.detail ?? 'no reason given',
      });
  }
}
