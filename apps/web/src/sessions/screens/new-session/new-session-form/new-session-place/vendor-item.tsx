import { AgentMark, ChipSelectItem } from '@oppenheimer/design-system-web';
import type { PlaceCloud } from '../../../../lib/session-options';

/**
 * A vendor's row of the place chip's Cloud tab: its agent's mark, its name,
 * and whose key it runs on, or the word for a vendor with no key yet.
 */
export function VendorItem({
  vendor,
  selected,
  onClick,
}: {
  vendor: PlaceCloud;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <ChipSelectItem
      selected={selected}
      drills={false}
      aria-label={vendor.label}
      leading={<AgentMark agent={vendor.agent} />}
      trailing={
        <span className="flex min-w-0 shrink items-center gap-1.5 text-xs text-fg-muted">
          <span className="truncate">{vendor.description}</span>
        </span>
      }
      onClick={onClick}
    >
      {vendor.label}
    </ChipSelectItem>
  );
}
