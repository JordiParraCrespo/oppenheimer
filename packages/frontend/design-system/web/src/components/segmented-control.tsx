'use client';

import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';

import { cn } from '../lib/utils';

/**
 * SegmentedControl — two or three ways to read the same thing, one of them
 * always on (Command / Agent prompt). A pill on the
 * hover surface with 2px of inset; the active segment lifts onto the card
 * colour in full ink, the others sit muted. 11.5px, because it labels a panel
 * rather than acting on it. Never a form value: for that, `RadioGroup`. In a
 * bot's panel (`ActivityPanelChoice`) it also sets what applies when pressed.
 * There the lit one may only be a default: `onRepeat` hears it pressed again.
 *
 * Exactly one segment is on, so the value is a string, not the primitive's
 * array.
 *
 * Never tabs: a row that switches which view a page or pane shows is
 * `PillTabs`. `size` is the track's, on the control ramp so it stands level
 * with the buttons beside it: `sm` (the default, 28px, 11.5px) labels a
 * panel; `md` (34px, 13px medium) sets how a pane reads (Unified / Split);
 * `lg` (42px, 13.5px medium) for the same on a page's top row. On a
 * track wider than its column (a phone) the segments keep their line and the
 * pill scrolls sideways. `tone="strong"` draws the track a step darker, where it
 * spans a column of its own ground (a bot's panel).
 *
 * ```tsx
 * <SegmentedControl value={tab} onValueChange={setTab} aria-label="Format">
 *   <SegmentedControlItem value="cmd">Command</SegmentedControlItem>
 *   <SegmentedControlItem value="prompt">Agent prompt</SegmentedControlItem>
 * </SegmentedControl>
 * ```
 */
function SegmentedControl({
  value,
  onValueChange,
  onRepeat,
  size = 'sm',
  tone = 'quiet',
  className,
  ...props
}: Omit<ToggleGroupPrimitive.Props, 'value' | 'defaultValue' | 'onValueChange' | 'multiple'> & {
  value: string;
  onValueChange: (value: string) => void;
  /** The segment already on was pressed. */
  onRepeat?: () => void;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'quiet' | 'strong';
}) {
  return (
    <ToggleGroupPrimitive
      data-slot="segmented-control"
      data-size={size}
      data-tone={tone}
      value={[value]}
      onValueChange={(next) => {
        const picked = next[0];
        if (picked === undefined) onRepeat?.();
        if (typeof picked === 'string' && picked !== value) onValueChange(picked);
      }}
      className={cn('group/segmented no-scrollbar inline-flex h-(--control-h-sm) w-fit max-w-full gap-0.5 overflow-x-auto rounded-pill bg-hover-surface p-0.5 data-[size=md]:h-(--control-h-md) data-[size=lg]:h-(--control-h-lg) data-[size=lg]:p-1 data-[tone=strong]:bg-active-surface', className)}
      {...props}
    />
  );
}

function SegmentedControlItem({
  className,
  children,
  ...props
}: TogglePrimitive.Props) {
  return (
    <TogglePrimitive
      data-slot="segmented-control-item"
      className={cn(
        'inline-flex shrink-0 items-center gap-2 rounded-pill px-[9px] text-[11.5px] leading-normal whitespace-nowrap text-fg-muted outline-none transition-[background-color,color] duration-fast ease-standard hover:text-fg focus-visible:ring-2 focus-visible:ring-ring data-pressed:bg-card data-pressed:text-fg',
        'group-data-[size=md]/segmented:px-3.5 group-data-[size=md]/segmented:text-[13px] group-data-[size=md]/segmented:font-medium',
        'group-data-[size=lg]/segmented:px-4 group-data-[size=lg]/segmented:text-[13.5px] group-data-[size=lg]/segmented:font-medium',
        className,
      )}
      {...props}
    >
      {children}
    </TogglePrimitive>
  );
}

export { SegmentedControl, SegmentedControlItem };
