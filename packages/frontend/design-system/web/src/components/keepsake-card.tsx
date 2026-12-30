'use client';

import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import type * as React from 'react';

import { cn } from '../lib/utils';
import { Skeleton } from './skeleton';

const TONES = { clay: 'keepsake-clay', tide: 'keepsake-tide' } as const;
const FRAME = 'rounded-cover flex aspect-[8/7] min-w-0 flex-col p-4 @md:p-6';

/**
 * KeepsakeCard — the cover of something a bot keeps about itself, its soul or
 * its memory, drawn as an object you pick up rather than a settings panel: a
 * toned ground (`clay` warm, `tide` cool), the name at the top, large where there is room, a short
 * mono caption under it, and at the foot the date it last changed and a glyph
 * for what it holds. The whole card opens what it stands for, so it
 * renders a button by default and takes `render` for a link.
 *
 * The ground is the system's one two-hue gradient (`keepsake` in
 * `globals.css`), the same in both themes, so the ink is always white.
 */
function KeepsakeCard({
  tone,
  title,
  caption,
  date,
  icon,
  render,
  className,
  ...props
}: useRender.ComponentProps<'button'> &
  Omit<React.ComponentProps<'button'>, 'children' | 'title'> & {
    tone: keyof typeof TONES;
    title: React.ReactNode;
    /** One short line under the title, set in spaced mono capitals. */
    caption?: React.ReactNode;
    /** When it last changed, already formatted: `12.07.26`. */
    date?: React.ReactNode;
    /** A filled glyph for what the card holds, at its foot on the right. */
    icon?: React.ReactNode;
  }) {
  return useRender({
    defaultTagName: 'button',
    render,
    props: mergeProps<'button'>(
      {
        type: 'button',
        className: cn(
          'keepsake',
          TONES[tone],
          FRAME,
          'w-full text-left no-underline transition-[filter] duration-fast ease-standard hover:no-underline hover:brightness-105 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring',
          className,
        ),
        children: (
          <>
            <span data-slot="keepsake-card-title" className="text-body font-semibold uppercase text-white @md:text-h3">
              {title}
            </span>
            {caption ? (
              <span className="mt-0.5 font-mono text-micro uppercase tracking-wide @md:mt-1.5 @md:tracking-[0.18em] text-white/90">
                {caption}
              </span>
            ) : null}
            <span className="mt-auto flex items-end justify-between gap-3">
              <span className="figures text-xs text-white/90 @md:text-body">{date}</span>
              {icon ? (
                <span className="text-white/90 [&_svg]:size-4.5 @md:[&_svg]:size-7 [&_svg]:fill-current" aria-hidden>
                  {icon}
                </span>
              ) : null}
            </span>
          </>
        ),
      },
      props,
    ),
  });
}

/** Two cards side by side, sized by the room they have: small in a panel, large on a page. */
function KeepsakeCardGrid({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="keepsake-card-grid"
      className={cn('@container grid grid-cols-2 gap-3', className)}
      {...props}
    />
  );
}

/** A card while what it stands for loads, in the card's shape. */
function KeepsakeCardSkeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return <Skeleton className={cn(FRAME, className)} {...props} />;
}

export { KeepsakeCard, KeepsakeCardGrid, KeepsakeCardSkeleton };
