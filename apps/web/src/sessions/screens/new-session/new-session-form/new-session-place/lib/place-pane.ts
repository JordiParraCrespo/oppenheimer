import type { HostCloudRow, PlaceHost } from '../../../../../lib/session-options';

/**
 * What the place chip's list shows: the hosts and the clouds, a host's
 * places, the hosts an agent's cloud starts from, or the environments of the
 * host picked to start Codex's.
 */
export type PlacePane =
  | { kind: 'root' }
  | { kind: 'host'; host: PlaceHost }
  | { kind: 'start-from'; cloud: HostCloudRow }
  | { kind: 'environments'; cloud: HostCloudRow; host: { value: string; label: string } };

export const ROOT_PANE: PlacePane = { kind: 'root' };

/** The root's two lists, a tab each: the hosts, and the clouds. */
export type PlaceTab = 'hosts' | 'cloud';
