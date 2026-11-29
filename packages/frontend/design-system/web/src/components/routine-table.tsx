import type * as React from 'react';

import { cn } from '../lib/utils';
import { Skeleton } from './skeleton';
import { StatusDot, type StatusState } from './status-dot';
import { variedWidth } from '../internal/varied-width';

const GRID =
  'grid items-center gap-x-3.5 px-3 max-sm:grid-cols-[minmax(0,1fr)_auto_28px] max-sm:gap-y-1 max-sm:py-2.5 max-sm:[grid-template-areas:"name_status_menu"_"trigger_next_next"] sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.3fr)_minmax(0,1fr)_96px_32px]';

/** Where each cell sits on a phone, where the row is two lines (`GRID`). */
const AREA = {
  name: 'max-sm:[grid-area:name]',
  trigger: 'max-sm:[grid-area:trigger] max-sm:pl-10.5',
  next: 'max-sm:[grid-area:next] max-sm:items-end max-sm:text-right',
  status: 'max-sm:[grid-area:status]',
  menu: 'max-sm:[grid-area:menu]',
};

/**
 * RoutineTable — the Routines overview: one row per routine in an 18px
 * card, four columns (the routine with its glyph and agent · model ·
 * project line, the trigger in words, the next run as clock time plus a
 * mono countdown, the status) and an ellipsis. Rows are 54px on a 10px
 * radius and take the hover wash; a paused routine dims its title. Headers
 * are 12.5px subtle text, not a table header.
 *
 * Under 640px the four columns do not fit, so a row is two lines: the
 * routine, its status and the ellipsis, then the trigger under the name and
 * the next run at the right. The head, which names columns, is not drawn.
 *
 * Composed from parts so a screen can render what it has: the head, the
 * rows, or the empty line. `RoutineTableRowSkeleton` is a row's place before
 * the routines answer, on the same grid.
 */
function RoutineTable({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="routine-table"
      role="table"
      className={cn('flex flex-col rounded-lg bg-card p-1.5', className)}
      {...props}
    />
  );
}

function RoutineTableHead({
  columns = ['Routine', 'Trigger', 'Next run', 'Status'],
  className,
  ...props
}: React.ComponentProps<'div'> & { columns?: [React.ReactNode, React.ReactNode, React.ReactNode, React.ReactNode] }) {
  return (
    <div
      role="row"
      data-slot="routine-table-head"
      className={cn(GRID, 'h-9 text-[12.5px] text-fg-subtle max-sm:hidden', className)}
      {...props}
    >
      {columns.map((column, i) => (
        <span key={`${i}-${String(column)}`} role="columnheader">
          {column}
        </span>
      ))}
      <span />
    </div>
  );
}

function RoutineTableRow({
  icon,
  name,
  sub,
  trigger,
  next,
  nextRelative,
  status,
  statusLabel,
  paused,
  action,
  menuOpen,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & {
  icon: React.ReactNode;
  name: React.ReactNode;
  /** "Claude Code · Claude Sonnet 5.5 · XRP Mobile". */
  sub?: React.ReactNode;
  trigger: React.ReactNode;
  /** "Tomorrow, 02:00", "On next event", or "—". */
  next: React.ReactNode;
  /** Mono countdown under it ("in 14h 56m 54s"). */
  nextRelative?: React.ReactNode;
  status: StatusState;
  statusLabel: React.ReactNode;
  paused?: boolean;
  /** The ellipsis (a menu trigger). */
  action?: React.ReactNode;
  menuOpen?: boolean;
}) {
  return (
    <div
      role="row"
      data-slot="routine-table-row"
      data-paused={paused || undefined}
      data-menu-open={menuOpen || undefined}
      className={cn(
        GRID,
        'relative min-h-[54px] cursor-pointer rounded-sm transition-colors duration-fast hover:bg-hover-surface data-menu-open:z-30 data-menu-open:bg-hover-surface',
        className,
      )}
      {...props}
    >
      <div role="cell" className={cn('flex min-w-0 items-center gap-3', AREA.name)}>
        <span
          aria-hidden
          className="flex size-[30px] shrink-0 items-center justify-center rounded-pill bg-hover-surface text-fg [&_svg:not([class*=size-])]:size-3.5"
        >
          {icon}
        </span>
        <span className="flex min-w-0 flex-col gap-px">
          <span className={cn('truncate text-sm font-medium', paused ? 'text-fg-muted' : 'text-fg')}>{name}</span>
          {sub ? <span className="truncate text-[12.5px] text-fg-subtle">{sub}</span> : null}
        </span>
      </div>
      <span role="cell" className={cn('truncate text-[13px] text-fg-muted', AREA.trigger)}>
        {trigger}
      </span>
      <span
        role="cell"
        className={cn('flex flex-col gap-px text-[13px] whitespace-nowrap text-fg-muted', AREA.next)}
      >
        <span>{next}</span>
        {nextRelative ? <span className="figures text-[11.5px] text-fg-subtle">{nextRelative}</span> : null}
      </span>
      <span role="cell" className={AREA.status}>
        <StatusDot state={status} density="compact" pulse={status === 'running'}>
          {statusLabel}
        </StatusDot>
      </span>
      <span
        role="cell"
        className={cn('flex justify-end [&_button]:size-7 [&_button]:text-fg-muted [&_button:hover]:text-fg', AREA.menu)}
      >
        {action}
      </span>
    </div>
  );
}

const SKELETON_NAMES = ['w-36', 'w-28', 'w-44', 'w-32'] as const;
const SKELETON_SUBS = ['w-48', 'w-40', 'w-52', 'w-36'] as const;
const SKELETON_TRIGGERS = ['w-28', 'w-36', 'w-24', 'w-32'] as const;

/**
 * RoutineTableRowSkeleton — a `RoutineTableRow` before the routines answer:
 * the 54px row on the same grid, the glyph's round slot, the name and its
 * sub line, the trigger, the next run with its countdown and the status as
 * bars at their lines' heights, and the ellipsis's place. `index` varies the
 * widths.
 */
function RoutineTableRowSkeleton({ index = 0, className, ...props }: React.ComponentProps<'div'> & { index?: number }) {
  return (
    <div
      aria-hidden
      data-slot="routine-table-row-skeleton"
      className={cn(GRID, 'min-h-[54px]', className)}
      {...props}
    >
      <div className={cn('flex min-w-0 items-center gap-3', AREA.name)}>
        <Skeleton shape="pill" className="size-[30px] shrink-0" />
        <span className="flex min-w-0 flex-col gap-px">
          <span className="flex h-5 items-center">
            <Skeleton shape="sm" className={cn('h-3 max-w-full', variedWidth(index, SKELETON_NAMES))} />
          </span>
          <span className="flex h-4.5 items-center">
            <Skeleton shape="sm" className={cn('h-2.5 max-w-full', variedWidth(index, SKELETON_SUBS))} />
          </span>
        </span>
      </div>
      <span className={cn('flex h-5 min-w-0 items-center', AREA.trigger)}>
        <Skeleton shape="sm" className={cn('h-2.5 max-w-full', variedWidth(index, SKELETON_TRIGGERS))} />
      </span>
      <span className={cn('flex flex-col gap-px', AREA.next)}>
        <span className="flex h-5 items-center">
          <Skeleton shape="sm" className="h-2.5 w-24" />
        </span>
        <span className="flex h-4 items-center">
          <Skeleton shape="sm" className="h-2 w-16" />
        </span>
      </span>
      <span className={cn('flex h-5 items-center gap-2', AREA.status)}>
        <Skeleton shape="pill" className="size-1.5" />
        <Skeleton shape="sm" className="h-2.5 w-12" />
      </span>
      <span className={AREA.menu} />
    </div>
  );
}

export { RoutineTable, RoutineTableHead, RoutineTableRow, RoutineTableRowSkeleton };
