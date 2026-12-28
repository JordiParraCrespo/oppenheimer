import { ChipSelectItem, dotVariants } from '@oppenheimer/design-system-web';
import { ChevronRight } from '@oppenheimer/design-system-web/icons';
import type { PlaceHost } from '../../../../lib/session-options';

/**
 * A row of the place chip's Hosts tab: the host's presence dot, its name, and
 * the place picked on it (`place`) or else its summary, with a way into its
 * Start in pane.
 */
export function HostItem({
  host,
  place,
  onClick,
}: {
  host: PlaceHost;
  /** The place picked on this host, in words; null while another is picked. */
  place: string | null;
  onClick: () => void;
}) {
  return (
    <ChipSelectItem
      selected={place !== null}
      drills
      aria-label={host.label}
      leading={<span className={dotVariants({ state: host.online ? 'running' : 'idle' })} />}
      trailing={
        <span className="flex min-w-0 shrink items-center gap-1.5 text-xs text-fg-muted">
          <span className="truncate">{place ?? host.description}</span>
          <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />
        </span>
      }
      onClick={onClick}
    >
      {host.label}
    </ChipSelectItem>
  );
}
