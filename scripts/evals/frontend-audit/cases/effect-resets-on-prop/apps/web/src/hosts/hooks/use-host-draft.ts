import type { HostEntity } from '@oppenheimer/frontend-consumer';
import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';

/**
 * The name being typed for a host, starting from its current one. Opening the
 * panel on another host starts the draft over from that host's name.
 */
export function useHostDraft(host: HostEntity) {
  const [draft, setDraft] = useState(host.name);

  useOncePer(host.name, () => setDraft(host.name));

  return { draft, setDraft, dirty: draft !== host.name };
}
