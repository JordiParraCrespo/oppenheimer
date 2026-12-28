import { useHostFolders } from '@oppenheimer/frontend-consumer/react';
import { useOncePer } from '@oppenheimer/frontend-core/react';
import { expandPath } from '@oppenheimer/shared/sessions';
import { useRef } from 'react';

/**
 * Turn an address's `?path=~/…` into the host's absolute path once the host
 * has said where its home is: Settings' **Open terminal** names `~`, and a
 * session can only be started in a path the host knows. Applied once per host
 * and path; a pick by hand after it stays.
 */
export function useSearchFolder(
  hostId: string,
  path: string,
  onResolved: (path: string, home: string) => void,
) {
  const { data: home } = useHostFolders(hostId, null, { select: (listing) => listing.home });
  const absolute = home ? expandPath(path, home) : null;
  const key = `${hostId}:${path}`;

  // `useOncePer` forgets while another host has not answered; the folder must
  // not be written again over a pick by hand when the first host is back.
  const applied = useRef<string | null>(null);
  useOncePer(absolute ? key : null, () => {
    if (!home || !absolute || applied.current === key) return;
    applied.current = key;
    onResolved(absolute, home);
  });
}
