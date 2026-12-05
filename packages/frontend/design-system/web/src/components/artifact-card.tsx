'use client';

import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { FileCode2Icon, FileTextIcon } from 'lucide-react';
import type * as React from 'react';

import { cn } from '../lib/utils';
import { Skeleton } from './skeleton';

const FRAME = 'flex min-w-0 flex-col overflow-hidden rounded-lg border border-border-subtle bg-card';
const COVER = 'flex h-28 items-center justify-center border-b border-border-subtle bg-hover-surface';

/**
 * When a card's checkbox and quick action show: on hover, on focus within,
 * or while the grid is selecting (the checkbox only). Hidden, they take no
 * press, so a tap on a phone opens the page; a device with no hover shows the
 * action at all times, since it has no other way to reach it.
 */
const OVERLAY_SHOWN =
  'pointer-events-none opacity-0 transition-opacity duration-fast group-hover/artifact:pointer-events-auto group-hover/artifact:opacity-100 group-focus-within/artifact:pointer-events-auto group-focus-within/artifact:opacity-100';
const SELECT_SHOWN = cn(
  OVERLAY_SHOWN,
  'group-data-selecting/artifact:pointer-events-auto group-data-selecting/artifact:opacity-100',
);
const ACTION_SHOWN = cn(
  OVERLAY_SHOWN,
  '[@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100 group-data-selecting/artifact:invisible',
);

/**
 * ArtifactCard — one page a bot published, in Artifacts' gallery: a cover
 * with the page's kind (`html`, a laid-out page; `markdown`, a document), the
 * title at 15px semibold over two lines at most, and a meta line under it
 * (who published it, when). The cover draws no preview: a bot's page never
 * runs outside its sandboxed viewer. The whole card is the way into the
 * page, so it renders a button by default and takes `render` for a link.
 *
 * `select` (a `Checkbox`) and `action` (a quiet `IconButton`, Delete) sit over
 * the cover's top corners, beside the card rather than in it so a control
 * never nests in the link. Both show on hover or focus; the checkbox shows on
 * every card while the grid is `selecting`, and the action steps aside then,
 * since the selection bar acts on the picked cards. A `selected` card takes
 * the selected wash and the primary border.
 */
function ArtifactCard({
  kind,
  title,
  meta,
  select,
  selected,
  selecting,
  action,
  render,
  className,
  ...props
}: useRender.ComponentProps<'button'> &
  Omit<React.ComponentProps<'button'>, 'children' | 'title'> & {
    kind: 'html' | 'markdown';
    title: React.ReactNode;
    /** Who published it and when: `Ledger · 2 hours ago`. */
    meta?: React.ReactNode;
    /** The card's checkbox, a small `Checkbox`, over the cover's top left. */
    select?: React.ReactNode;
    selected?: boolean;
    /** Something in the grid is selected: every card shows its checkbox. */
    selecting?: boolean;
    /** A quick action over the cover's top right: a quiet `IconButton`. */
    action?: React.ReactNode;
  }) {
  const Glyph = kind === 'html' ? FileCode2Icon : FileTextIcon;
  const card = useRender({
    defaultTagName: 'button',
    render,
    props: mergeProps<'button'>(
      {
        type: 'button',
        className: cn(
          FRAME,
          'w-full text-left text-fg no-underline outline-none transition-colors duration-fast ease-standard hover:bg-card-hover hover:no-underline focus-visible:outline-2 focus-visible:outline-ring',
          selected && 'border-primary bg-selected-surface hover:bg-selected-surface',
          className,
        ),
        children: (
          <>
            <span data-slot="artifact-card-cover" className={COVER}>
              <Glyph className="size-6 text-fg-muted" aria-hidden />
            </span>
            <span data-slot="artifact-card" className="flex min-w-0 flex-col gap-1 px-4 pt-3.5 pb-4">
              <span className="line-clamp-2 text-operate font-semibold">{title}</span>
              {meta ? (
                <span className="flex min-w-0 items-center gap-1.5 truncate text-xs text-fg-subtle">{meta}</span>
              ) : null}
            </span>
          </>
        ),
      },
      props,
    ),
  });

  if (select === undefined && action === undefined) return card;
  return (
    <div
      data-slot="artifact-card-row"
      data-selecting={selecting || undefined}
      className="group/artifact relative grid min-w-0"
    >
      {card}
      {select !== undefined ? (
        <span className={cn('absolute top-2.5 left-2.5 flex size-7 items-center justify-center', SELECT_SHOWN)}>
          {select}
        </span>
      ) : null}
      {action !== undefined ? (
        <span className={cn('absolute top-2 right-2 flex items-center', ACTION_SHOWN)}>{action}</span>
      ) : null}
    </div>
  );
}

/** The cards at 240px or more each, as many to a row as fit. */
function ArtifactCardGrid({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="artifact-card-grid"
      className={cn('grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3', className)}
      {...props}
    />
  );
}

/** A card while the artifacts load, in the card's own shape. */
function ArtifactCardSkeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div data-slot="artifact-card-skeleton" className={cn(FRAME, className)} aria-hidden {...props}>
      {/* A block stands in here: the cover is one flat block with a glyph, drawn the same height. */}
      <Skeleton className="h-28 rounded-none" />
      <div className="flex flex-col gap-2 px-4 pt-3.5 pb-4">
        <Skeleton className="h-4 w-3/5" />
        <Skeleton className="h-3 w-2/5" />
      </div>
    </div>
  );
}

export { ArtifactCard, ArtifactCardGrid, ArtifactCardSkeleton };
