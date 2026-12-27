import { PillTab, PillTabs, StatusDot } from '@oppenheimer/design-system-web';
import type { HostEntity } from '@oppenheimer/frontend-consumer';
import { useRef } from 'react';

/**
 * The hosts as tabs across the top of the terminal pane. A host that has been
 * online at least once while the pane was open keeps its dot lit, so a blip
 * in its heartbeat does not flicker the whole strip.
 */
export function HostTabStrip({
  hosts,
  activeId,
  onSelect,
}: {
  hosts: HostEntity[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  const seenOnline = useRef(new Set<string>());
  for (const host of hosts) {
    if (host.online) seenOnline.current.add(host.id);
  }

  return (
    <PillTabs size="sm" value={activeId} onValueChange={onSelect}>
      {hosts.map((host) => (
        <PillTab key={host.id} value={host.id}>
          <StatusDot state={seenOnline.current.has(host.id) ? 'running' : 'idle'} density="compact">
            {host.name}
          </StatusDot>
        </PillTab>
      ))}
    </PillTabs>
  );
}
