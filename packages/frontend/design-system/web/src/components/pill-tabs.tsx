'use client';

import { mergeProps } from '@base-ui/react/merge-props';
import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';
import { useRender } from '@base-ui/react/use-render';
import type * as React from 'react';

import { cn } from '../lib/utils';

type PillTabsSize = 'md' | 'sm';

/**
 * PillTabs — switches views inside a page: Routines / Runs at the top, the
 * template categories, the run status tabs. Bare pills with no track; the
 * selected one takes a tonal fill (the card colour on the canvas, the hover
 * wash inside a card), never a colour. A `count` rides inside the tab in
 * mono, and a label that is a name a machine reads (`SOUL.md`) is set in
 * mono with `mono`. Two sizes, on the control ramp: `md` (34px, 14px medium)
 * for a page's top row, `sm` (28px, 13px) inside a card's filter row or under
 * a heading.
 *
 * Exactly one tab is on, so the value is a string. For a form's two ways to
 * read one panel use `SegmentedControl`; for a route, tabs are links:
 * `PillTabNav` and `PillTabLink`.
 */
function PillTabs({
  value,
  onValueChange,
  size = 'md',
  className,
  ...props
}: Omit<ToggleGroupPrimitive.Props, 'value' | 'defaultValue' | 'onValueChange' | 'multiple'> & {
  value: string;
  onValueChange: (value: string) => void;
  size?: PillTabsSize;
}) {
  return (
    <ToggleGroupPrimitive
      data-slot="pill-tabs"
      data-size={size}
      value={[value]}
      onValueChange={(next) => {
        const picked = next[0];
        if (typeof picked === 'string' && picked !== value) onValueChange(picked);
      }}
      className={cn('group/tabs flex flex-wrap gap-0.5', className)}
      {...props}
    />
  );
}

/** A tab's look, pressed (`data-pressed`) or current (`data-active`) alike. */
const TAB_CLASSES = cn(
  'inline-flex items-center gap-1.5 rounded-pill whitespace-nowrap text-fg-muted no-underline outline-none transition-[background-color,color] duration-fast ease-standard hover:text-fg hover:no-underline focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 data-pressed:text-fg data-active:text-fg',
  'group-data-[size=md]/tabs:h-(--control-h-md) group-data-[size=md]/tabs:px-3.5 group-data-[size=md]/tabs:text-operate group-data-[size=md]/tabs:font-medium group-data-[size=md]/tabs:tracking-[-0.006em] group-data-[size=md]/tabs:data-pressed:bg-card group-data-[size=md]/tabs:data-active:bg-card',
  'group-data-[size=sm]/tabs:h-(--control-h-sm) group-data-[size=sm]/tabs:px-[11px] group-data-[size=sm]/tabs:text-[13px] group-data-[size=sm]/tabs:data-pressed:bg-hover-surface group-data-[size=sm]/tabs:data-active:bg-hover-surface',
);

function PillTab({
  count,
  mono = false,
  className,
  children,
  ...props
}: TogglePrimitive.Props & { count?: React.ReactNode; mono?: boolean }) {
  return (
    <TogglePrimitive
      data-slot="pill-tab"
      className={cn(
        TAB_CLASSES,
        mono && 'font-mono font-normal group-data-[size=md]/tabs:text-[13px] group-data-[size=md]/tabs:font-normal',
        className,
      )}
      {...props}
    >
      {count !== undefined ? (
        // The label and its smaller mono count share a baseline: centred
        // on their own, the mono face's taller ascent lifts the count.
        <span className="inline-flex items-baseline gap-1.5">
          <span>{children}</span>
          <span className="figures text-[11px] leading-none text-fg-subtle">{count}</span>
        </span>
      ) : (
        children
      )}
    </TogglePrimitive>
  );
}

/**
 * The tabs of a route: a `nav` of `PillTabLink`s that look like `PillTabs`,
 * each a page, so the address says which is shown and Back walks them.
 * `label` names the strip for a screen reader.
 */
function PillTabNav({
  size = 'md',
  label,
  className,
  ...props
}: Omit<React.ComponentProps<'nav'>, 'aria-label'> & { size?: PillTabsSize; label: string }) {
  return (
    <nav
      data-slot="pill-tabs"
      data-size={size}
      aria-label={label}
      className={cn('group/tabs flex flex-wrap gap-0.5', className)}
      {...props}
    />
  );
}

/**
 * One tab of a `PillTabNav`: a link (the router's, through `render`) lit while
 * its page is the current one, which it says with `aria-current="page"`.
 */
function PillTabLink({
  active = false,
  render,
  className,
  ...props
}: useRender.ComponentProps<'a'> & { active?: boolean }) {
  return useRender({
    defaultTagName: 'a',
    render,
    props: mergeProps<'a'>(
      {
        className: cn(TAB_CLASSES, className),
        'aria-current': active ? 'page' : undefined,
      },
      props,
    ),
    state: { active },
    stateAttributesMapping: { active: (value) => (value ? { 'data-active': '' } : null) },
  });
}

export { PillTab, PillTabLink, PillTabNav, PillTabs };
export type { PillTabsSize };
