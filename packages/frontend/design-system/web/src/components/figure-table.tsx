import * as React from 'react';

import { cn } from '../lib/utils';
import { variedWidth } from '../internal/varied-width';
import { Skeleton } from './skeleton';

/**
 * FigureTable — a list of things with figures beside each, in the Runs
 * list's shape: a 36px head of column names in the subtle ink, a 44px row per
 * thing, and `RunsListFoot` under the rows when the list is paged. The first
 * cell (`FigureTableLabel`) takes the room left and truncates; each
 * `FigureTableCell` is a figure, right-aligned in mono at one width, so a
 * column of numbers lines up down the page.
 *
 * A figure that matters less names the container width it shows `from`, and
 * leaves the row narrower than that: the table measures its own width, not
 * the viewport's, so it holds in a panel beside a sidebar as on a phone. Head
 * and rows take the same `from` for a column.
 *
 * Sits inside a `Panel` (the panel is the card); the rows reach into the
 * panel's padding so a row's hover spans the card.
 */
function FigureTable({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="figure-table" role="table" className={cn('@container -mx-3 flex flex-col', className)} {...props} />;
}

const IN_HEAD = React.createContext(false);

const ROW = 'flex items-center gap-4 px-3';

/** The row of column names. */
function FigureTableHead({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <IN_HEAD.Provider value>
      <div
        role="row"
        data-slot="figure-table-head"
        className={cn(ROW, 'h-9 text-[12.5px] text-fg-subtle', className)}
        {...props}
      />
    </IN_HEAD.Provider>
  );
}

/** One thing and its figures. */
function FigureTableRow({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      role="row"
      data-slot="figure-table-row"
      className={cn(
        ROW,
        'h-11 rounded-sm text-operate text-fg transition-colors duration-fast hover:bg-hover-surface',
        className,
      )}
      {...props}
    />
  );
}

/** The container widths a figure can wait for before it shows. */
type FigureTableWidth = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl';

// Spelled out so Tailwind finds each class.
const FROM: Record<FigureTableWidth, string> = {
  sm: 'hidden @sm:flex',
  md: 'hidden @md:flex',
  lg: 'hidden @lg:flex',
  xl: 'hidden @xl:flex',
  '2xl': 'hidden @2xl:flex',
  '3xl': 'hidden @3xl:flex',
  '4xl': 'hidden @4xl:flex',
};

/** The thing's name: the room left, truncated. In the head, the first column's name. */
function FigureTableLabel({ className, children, ...props }: React.ComponentProps<'div'>) {
  const head = React.useContext(IN_HEAD);
  return (
    <div
      role={head ? 'columnheader' : 'cell'}
      data-slot="figure-table-label"
      className={cn('flex min-w-0 flex-1 items-center', className)}
      {...props}
    >
      <span className="truncate">{children}</span>
    </div>
  );
}

/** A figure, right-aligned at one width; in the head, its column's name. */
function FigureTableCell({
  from,
  className,
  ...props
}: React.ComponentProps<'div'> & {
  /** The table width this column shows from; always, when left out. */
  from?: FigureTableWidth;
}) {
  const head = React.useContext(IN_HEAD);
  return (
    <div
      role={head ? 'columnheader' : 'cell'}
      data-slot="figure-table-cell"
      className={cn(
        'w-18 shrink-0 justify-end text-right whitespace-nowrap',
        from ? FROM[from] : 'flex',
        head ? null : 'figures text-[13px] text-fg-muted',
        className,
      )}
      {...props}
    />
  );
}

const SKELETON_LABELS = ['w-2/5', 'w-3/5', 'w-1/2', 'w-[45%]'] as const;

/**
 * FigureTableRowSkeleton — a row before its figures answer: the 44px row, the
 * label as a bar of varied width and a short bar per figure column, each
 * showing from the same width as its column. `index` varies the label's width.
 */
function FigureTableRowSkeleton({
  index = 0,
  figures,
  className,
  ...props
}: React.ComponentProps<'div'> & {
  index?: number;
  /** Each figure column's `from`, in order; `undefined` for one always shown. */
  figures: readonly (FigureTableWidth | undefined)[];
}) {
  return (
    <div aria-hidden data-slot="figure-table-row-skeleton" className={cn(ROW, 'h-11', className)} {...props}>
      <span className="flex h-5 min-w-0 flex-1 items-center">
        <Skeleton shape="sm" className={cn('h-3 max-w-full', variedWidth(index, SKELETON_LABELS))} />
      </span>
      {figures.map((from, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: the columns are fixed and never reorder
          key={i}
          className={cn('h-5 w-18 shrink-0 items-center justify-end', from ? FROM[from] : 'flex')}
        >
          <Skeleton shape="sm" className="h-2.5 w-10" />
        </span>
      ))}
    </div>
  );
}

export {
  FigureTable,
  FigureTableCell,
  FigureTableHead,
  FigureTableLabel,
  FigureTableRow,
  FigureTableRowSkeleton,
};
export type { FigureTableWidth };
