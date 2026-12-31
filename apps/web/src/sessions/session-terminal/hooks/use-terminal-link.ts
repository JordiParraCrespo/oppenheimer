import { useGlobalEvent } from '@oppenheimer/design-system-web';
import type { StreamStatus } from '@oppenheimer/frontend-consumer';
import { useHostPresence } from '@oppenheimer/frontend-consumer/react';
import { useOncePer, useSubscription, useTimeout } from '@oppenheimer/frontend-core/react';
import { useRef, useState } from 'react';
import { DIAL_GRACE_MS, RECONNECTED_FOR_MS } from '../../lib/host-link-phase';

/**
 * How a terminal's link stands, and what redials it: `follow` takes each
 * status the stream reports, `redial` dials it at once.
 *
 * Coming back online or visible redials on its own, so a waking laptop does
 * not sit out a thirty-second rung of the ladder. With `hostId`, an `offline`
 * link also watches the host list, and a poll that
 * finds the host online redials the same way, so a reader who has just brought
 * the runner back is not left on that rung either. Only a poll answered after
 * the link went away counts: the list read before it is the one that still
 * called the host online, and redialling on it would only meet `host_offline`
 * again. Not an offline→online edge either, because the API calls a host
 * online for thirty seconds after its last heartbeat, so a runner restarted
 * inside that window never reads offline at all.
 *
 * What the pane draws of it (`hostLinkPhaseOf`) is the rest of
 * the return: `awaySince`, when the link went offline and until it is live
 * again; `reconnected`, the link came back from being away a moment ago;
 * `slowDial`, the current dial has outlasted `DIAL_GRACE_MS`;
 * `hostName`, the list's name for it. While `held`, nothing is dialled yet, so
 * no dial is slow.
 */
export function useTerminalLink(
  hostId: string | undefined,
  redial: () => void,
  { held }: { held: boolean },
) {
  const [status, setStatus] = useState<StreamStatus>('connecting');
  // When the link went offline, held until it is live again; the ref is what
  // `follow` reads, the state what the pane draws.
  const awayRef = useRef<number | null>(null);
  const [awaySince, setAwaySince] = useState<number | null>(null);
  // The link came back from being away, for the moment the pane says so.
  const [reconnected, setReconnected] = useState(false);

  const away = (since: number | null) => {
    awayRef.current = since;
    setAwaySince(since);
  };
  const follow = (next: StreamStatus) => {
    setStatus(next);
    if (next === 'offline' && awayRef.current === null) away(Date.now());
    else if (next === 'live' && awayRef.current !== null) {
      away(null);
      setReconnected(true);
    } else if (next === 'closed') away(null);
  };

  const wake = () => {
    if (document.visibilityState === 'visible') redial();
  };
  useGlobalEvent('window', 'online', wake);
  useGlobalEvent('document', 'visibilitychange', wake);

  // No host, no list to watch: a shared pane's holder may not be signed in,
  // and the hosts are not theirs to read.
  const presence = useHostPresence({
    enabled: hostId !== undefined,
    watching: hostId !== undefined && status === 'offline',
    select: (hosts) => hosts.find((host) => host.id === hostId),
  });
  const hostBack =
    status === 'offline' &&
    (presence.data?.online ?? false) &&
    awaySince !== null &&
    presence.dataUpdatedAt > awaySince;
  useOncePer(hostBack ? true : null, redial);

  useTimeout(reconnected ? true : null, RECONNECTED_FOR_MS, () => setReconnected(false));

  // A dial says so only once it is slow; the one a pane opens with lands first.
  // The clock lives here because something has to re-render when the grace
  // runs out; what the grace means is `hostLinkPhaseOf`'s.
  const [slowDial, setSlowDial] = useState(false);
  useSubscription(status === 'connecting' && !held ? true : null, () => {
    const timer = setTimeout(() => setSlowDial(true), DIAL_GRACE_MS);
    return () => {
      clearTimeout(timer);
      setSlowDial(false);
    };
  });

  return { status, awaySince, reconnected, slowDial, hostName: presence.data?.name, follow };
}
