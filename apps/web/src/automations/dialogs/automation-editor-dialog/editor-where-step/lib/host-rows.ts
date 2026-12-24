import type { HostEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

/**
 * The hosts as the Host field lists them. In Claude Code's cloud
 * (`startsCloud`) the account a run goes out on is the host's, so that is its
 * line; a host that is online and cannot start one is shown, off.
 */
export function hostRowsOf(hosts: readonly HostEntity[], startsCloud: boolean, t: TFunction) {
  return hosts.map((host) => {
    const cannot = startsCloud && host.online && host.details.startsCloud['claude-code'] === false;
    return {
      value: host.id,
      label: host.name,
      disabled: cannot,
      description: cannot ? t('automations.editor.cannotStartCloud') : lineOf(host, startsCloud, t),
    };
  });
}

function lineOf(host: HostEntity, startsCloud: boolean, t: TFunction): string {
  if (!startsCloud) return host.summary;
  return host.details.claudeAccount ?? t('automations.editor.accountUnknown');
}
