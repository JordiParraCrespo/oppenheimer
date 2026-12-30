import type { HostCloudAgentId } from '@oppenheimer/shared/agents';
import type { HostEntity } from '../../hosts/host.entity';

/**
 * The host a session in `agent`'s cloud starts from.
 * Online hosts the API says can start it come first, then ones it could not
 * vouch for either way (`null`: online, its link held by another replica),
 * and within each the picked host before the rest. Null when none qualifies;
 * a host the API says cannot is never chosen.
 */
export function hostCloudHost(
  hosts: readonly HostEntity[],
  pickedId: string | null,
  agent: HostCloudAgentId,
): HostEntity | null {
  const picked = hosts.find((host) => host.id === pickedId);
  for (const verdict of [true, null] as const) {
    const fits = (host: HostEntity) => host.online && host.details.startsCloud[agent] === verdict;
    if (picked && fits(picked)) return picked;
    const other = hosts.find(fits);
    if (other) return other;
  }
  return null;
}

/**
 * Whether `host` is online and the API says it cannot start `agent`'s cloud.
 * Offline is not "cannot": the session waits for the host, as on any place.
 */
export function cannotStartCloud(host: HostEntity, agent: HostCloudAgentId): boolean {
  return host.online && host.details.startsCloud[agent] === false;
}
