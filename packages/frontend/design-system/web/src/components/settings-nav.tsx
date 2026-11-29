// uncatalogued: Settings' navigation, drawn by the kit's settings sidebar
'use client';

import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import { ChevronLeftIcon } from 'lucide-react';
import * as React from 'react';

import { cn } from '../lib/utils';

/**
 * SettingsNav — the plain sidebar of the Settings pages: a way back to
 * the console on top, then eyebrow-labelled groups (Account, Workspace)
 * of 32px rows with an icon, a label and a mono count on the right. The
 * current row is lit (the sidebar's active surface) and medium weight. It is
 * the version-1 glass rail at 264px: the sidebar surface at 72% over the
 * page, blurred.
 *
 * It has two layouts, and the width picks one with no script or re-render:
 * the `STRIP` under 768px, where there is no room for a column beside the
 * page (the same rows side by side on one line that scrolls sideways, the
 * current row scrolled into view and the row past the edge cut off to say
 * there is more, the group labels dropped, the hairline under it), and the
 * `RAIL` from 768px. A wrapping strip cost a phone three lines of a bot's
 * eight pages before the page began. Each part
 * below names its two layouts the same way. The parent puts the nav above
 * the page or beside it (`SettingsShell`).
 */
const NAV = {
  surface:
    'shrink-0 border-sidebar-border bg-sidebar/72 text-sidebar-foreground backdrop-blur-[20px] backdrop-saturate-[1.8]',
  strip:
    'no-scrollbar flex w-full items-center gap-1 overflow-x-auto overscroll-x-contain border-b px-3 py-2',
  rail: 'md:w-[264px] md:flex-col md:items-stretch md:overflow-visible md:border-r md:border-b-0 md:pt-[18px] md:pb-0',
};

function SettingsNav({ className, ...props }: React.ComponentProps<'nav'>) {
  return <nav data-slot="settings-nav" className={cn(NAV.surface, NAV.strip, NAV.rail, className)} {...props} />;
}

const GROUP = {
  strip: 'flex shrink-0 items-center gap-0.5',
  rail: 'md:mt-1 md:flex-col md:items-stretch md:[&+&]:mt-3.5',
};

function SettingsNavGroup({ label, className, children, ...props }: React.ComponentProps<'div'> & { label: React.ReactNode }) {
  return (
    <div
      data-slot="settings-nav-group"
      className={cn(GROUP.strip, GROUP.rail, className)}
      {...props}
    >
      <span className="eyebrow hidden px-2.5 py-1.5 leading-(--leading-body) md:block">{label}</span>
      {children}
    </div>
  );
}

function SettingsNavItem({
  icon,
  count,
  active,
  className,
  render,
  ref,
  children,
  ...props
}: useRender.ComponentProps<'button'> &
  React.ComponentProps<'button'> & {
    icon?: React.ReactNode;
    count?: React.ReactNode;
    active?: boolean;
  }) {
  const itemRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (active) revealInStrip(itemRef.current);
  }, [active]);

  return useRender({
    defaultTagName: 'button',
    ref: ref ? [ref, itemRef] : itemRef,
    props: mergeProps<'button'>(
      {
        type: 'button',
        className: cn(
          'flex h-8 w-auto shrink-0 items-center gap-2.5 rounded-nav px-2.5 md:w-full md:shrink text-left text-operate text-fg no-underline outline-none transition-colors duration-instant ease-standard hover:bg-sidebar-item-hover hover:no-underline focus-visible:outline-2 focus-visible:outline-ring data-active:bg-sidebar-item-active data-active:font-medium [&_svg:not([class*=size-])]:size-[15px]',
          className,
        ),
        children: (
          <>
            {icon ? (
              <span aria-hidden className={cn('flex shrink-0', active ? 'text-fg' : 'text-sidebar-muted')}>
                {icon}
              </span>
            ) : null}
            <span className="min-w-0 flex-1 truncate">{children}</span>
            {count !== undefined ? <span className="figures shrink-0 text-[11px] text-fg-subtle">{count}</span> : null}
          </>
        ),
      },
      props,
    ),
    render,
    state: { slot: 'settings-nav-item', active: active || undefined },
  });
}

/**
 * Centres the current row in the strip when the strip scrolls sideways, and
 * does nothing in the rail. It moves the strip alone: `scrollIntoView` would
 * also scroll the page up or down to reach it.
 */
function revealInStrip(item: HTMLElement | null) {
  const strip = item?.closest<HTMLElement>('[data-slot="settings-nav"]');
  if (!item || !strip || strip.scrollWidth <= strip.clientWidth) return;
  const offset = item.getBoundingClientRect().left - strip.getBoundingClientRect().left;
  strip.scrollLeft += offset - (strip.clientWidth - item.offsetWidth) / 2;
}

/** The row at the top that leaves Settings: a left chevron and "Back to console". */
function SettingsNavBack({ className, children, ...props }: React.ComponentProps<typeof SettingsNavItem>) {
  return (
    <SettingsNavItem
      data-slot="settings-nav-back"
      icon={<ChevronLeftIcon />}
      className={cn('text-fg-muted md:mb-1', className)}
      {...props}
    >
      {children}
    </SettingsNavItem>
  );
}

export { SettingsNav, SettingsNavBack, SettingsNavGroup, SettingsNavItem };
