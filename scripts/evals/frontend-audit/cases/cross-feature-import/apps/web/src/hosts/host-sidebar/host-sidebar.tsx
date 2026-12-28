import { SessionFilterChips } from '@/sessions/sessions-sidebar/sessions-sidebar-head/session-filter-chips';

/** The hosts page reuses the sessions sidebar's chips to show its active filter. */
export function HostSidebar({
  hostId,
  label,
  onClear,
}: {
  hostId: string;
  label: string;
  onClear: () => void;
}) {
  return (
    <SessionFilterChips chips={[{ key: 'host', value: hostId, label }]} onClear={() => onClear()} />
  );
}
