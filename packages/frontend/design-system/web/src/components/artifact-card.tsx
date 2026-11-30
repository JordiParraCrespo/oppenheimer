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
 * ArtifactCard — one page a bot published, in Artifacts' gallery: a cover
 * with the page's kind (`html`, a laid-out page; `markdown`, a document), the
 * title at 15px semibold over two lines at most, and a meta line under it
 * (who published it, when). The cover draws no preview: a bot's page never
 * runs outside its sandboxed viewer. The whole card is the way into the
 * page, so it renders a button by default and takes `render` for a link.
 */
function ArtifactCard({
  kind,
  title,
  meta,
  render,
  className,
  ...props
}: useRender.ComponentProps<'button'> &
  Omit<React.ComponentProps<'button'>, 'children' | 'title'> & {
    kind: 'html' | 'markdown';
    title: React.ReactNode;
    /** Who published it and when: `Ledger · 2 hours ago`. */
    meta?: React.ReactNode;
  }) {
  const Glyph = kind === 'html' ? FileCode2Icon : FileTextIcon;
  return useRender({
    defaultTagName: 'button',
    render,
    props: mergeProps<'button'>(
      {
        type: 'button',
        className: cn(
          FRAME,
          'w-full text-left text-fg no-underline outline-none transition-colors duration-fast ease-standard hover:bg-card-hover hover:no-underline focus-visible:outline-2 focus-visible:outline-ring',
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
