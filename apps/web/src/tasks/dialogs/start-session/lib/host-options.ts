import type { ChipSelectOption } from '@oppenheimer/design-system-web';
import type { HostEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

/** The hosts a session runs on, each with its summary, or that it is offline. */
export function hostOptions(hosts: readonly HostEntity[], t: TFunction): ChipSelectOption[] {
  return hosts.map((host) => ({
    value: host.id,
    label: host.name,
    description: host.online ? host.summary : t('tasks.start.offlineShort'),
  }));
}

/**
 * The hosts that can start a session in Claude Code's cloud. The account it
 * runs on is the host's, so each host says whose. One that is online and
 * cannot start one is disabled; offline is not "cannot": the session waits
 * for the host, as on any place.
 */
export function cloudHostOptions(hosts: readonly HostEntity[], t: TFunction): ChipSelectOption[] {
  return hosts.map((host) => {
    const cannot = host.online && host.details.startsCloud['claude-code'] === false;
    return {
      value: host.id,
      label: host.name,
      disabled: cannot,
      description: cannot
        ? t('tasks.start.cannotStartCloud')
        : (host.details.claudeAccount ?? t('tasks.start.accountUnknown')),
    };
  });
}
