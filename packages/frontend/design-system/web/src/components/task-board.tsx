'use client';

import { ArrowDownIcon, FolderIcon, LayersIcon, PlayIcon, PlusIcon, TerminalIcon } from 'lucide-react';
import type * as React from 'react';

import { cn } from '../lib/utils';
import { Button } from './button';
import { Checkbox } from './checkbox';
import { dragIgnore, SortableGroup } from './drag';
import { Kbd } from './kbd';
import { IconButton } from './icon-button';
import { Skeleton } from './skeleton';
import { StatusDot, type StatusState } from './status-dot';
import { variedWidth } from '../internal/varied-width';

/**
 * The task board — Plan's tasks by status, one column each, built on the
 * drag layer: a column is a `SortableGroup`, a card sits in a `SortableItem`,
 * and the page's `DragProvider` with `useSortableGroups` moves ids between
 * columns. These parts only draw; which statuses exist, what a move saves
 * and what a click opens are the caller's.
 *
 * - `TaskBoard`: one row of however many columns it is given, at least
 *   272px each, scrolling sideways when the parent is narrower. It is as
 *   wide as its parent. On a page the caller marks it `data-bleed`, and
 *   `EditorPageBody` takes the scroller through the gutter to the frame's
 *   edge.
 * - `TaskColumn`: the head (the status on `StatusDot`, the count in mono, a
 *   + to add)
 *   over a tray on the hover wash, 12px round, that tints toward the
 *   selected wash while a card would land in it. Its `foot` follows the
 *   cards: `TaskColumnLoadMore` while the column has cards not read yet (or
 *   the failure of that read in its place), then `TaskColumnDivider`, then the
 *   `TaskColumnAdd` button or a `TaskComposer`.
 * - `TaskCard`: the card in the tray — a round `Checkbox` (green when
 *   done, the title then struck and muted), the title, two lines of notes,
 *   the project and milestone, the due date in mono (red when overdue, full ink
 *   when due within a day), the linked session, and Start session on hover.
 *   A `selected` card (picked to act on with others) takes the selected wash
 *   and a ring in the focus ink. An open task's priority leads its meta row.
 * - `TaskPriorityIcon`: a task's priority at icon size, each level in its
 *   own ink: Urgent a filled square in danger red with the "!" cut out of
 *   it, so it reads on any surface; High (warning orange), Medium (info
 *   blue) and Low (muted) three bars with three, two or one of them lit;
 *   none three quiet dashes.
 * - `TaskSelectionBar`: what the picked cards can do together, floating at
 *   the foot of the viewport — how many, then `children` (the actions).
 * - `TaskMarquee`: the rectangle a drag from the board's empty space draws
 *   to pick every card it touches, in viewport coordinates, on the focus ink.
 * - `TaskCardSkeleton`: a card's place before the tasks answer, on the
 *   card's own frame.
 */

type TaskStatus = 'todo' | 'doing' | 'review' | 'done';

/**
 * A task's status on the run-state vocabulary, so a task reads with the
 * same dot as everything else: Not started idle, In progress amber (`waiting`:
 * work under way, not yet settled), In review
 * pending (the work is in, waiting on someone to look), and Done completed
 * (the check, since a done task is finished).
 */
const TASK_STATUS_STATE: Record<TaskStatus, StatusState> = {
  todo: 'idle',
  doing: 'waiting',
  review: 'pending',
  done: 'completed',
};

function TaskBoard({ className, children, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="task-board"
      // The padding is room for a column header's focus outline, which the scroll box would cut.
      className={cn('-mt-1 overflow-x-auto overscroll-x-contain pt-1 [scrollbar-width:none]', className)}
      {...props}
    >
      <div className="grid auto-cols-[minmax(272px,1fr)] grid-flow-col items-start gap-3">{children}</div>
    </div>
  );
}

function TaskColumn({
  id,
  status,
  label,
  count,
  items,
  onAdd,
  addLabel,
  foot,
  accepts,
  className,
  children,
}: {
  /** The group id the drag layer moves cards into; usually the status. */
  id: string;
  status: TaskStatus;
  label: React.ReactNode;
  /** The count in mono; a placeholder's bar while the tasks load. */
  count?: React.ReactNode;
  /** The card ids in this column, in order. */
  items: readonly string[];
  onAdd?: () => void;
  /** The + button's name ("Add task to Not started"). */
  addLabel?: string;
  /** Under the cards: `TaskColumnAdd`, or a `TaskComposer` while adding. */
  foot?: React.ReactNode;
  accepts?: readonly string[];
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <section data-slot="task-column" data-status={status} className={cn('flex min-w-0 flex-col gap-2.5', className)}>
      <div className="flex h-7 items-center gap-2 pr-1 pl-1.5">
        <StatusDot state={TASK_STATUS_STATE[status]} density="compact" className="font-medium whitespace-nowrap">
          {label}
        </StatusDot>
        {count !== undefined ? <span className="figures text-xs text-fg-subtle">{count}</span> : null}
        <span className="flex-1" />
        {onAdd ? (
          <IconButton size="sm" aria-label={addLabel} onClick={onAdd}>
            <PlusIcon aria-hidden />
          </IconButton>
        ) : null}
      </div>
      <SortableGroup
        id={id}
        items={items}
        accepts={accepts}
        data={{ type: 'task-column', label: typeof label === 'string' ? label : id }}
        className="flex min-h-[140px] flex-col gap-1.5 rounded-lg bg-hover-surface p-1.5 transition-[background-color] duration-fast ease-standard data-over:bg-[color-mix(in_srgb,var(--selected-surface)_60%,var(--hover-surface))]"
      >
        {children}
        {foot}
      </SortableGroup>
    </section>
  );
}

/** A quiet row at a column's foot, under its cards: Add task. */
const COLUMN_FOOT_ROW =
  'flex h-(--control-h-md) items-center gap-2 rounded-sm px-2.5 text-sm text-fg-subtle transition-colors duration-fast ease-standard hover:bg-control-hover hover:text-fg-muted focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-3.5';

/** The column's foot: "+ Add task", quiet until hovered. */
function TaskColumnAdd({ className, children, ...props }: React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      data-slot="task-column-add"
      className={cn(
        COLUMN_FOOT_ROW,
        className,
      )}
      {...props}
    >
      <PlusIcon aria-hidden />
      {children}
    </button>
  );
}

/**
 * The column's next page: "Load more" right after the last card read, on the
 * card's own frame (its width, radius and padding) in a quiet ink, with an
 * arrow down to where the cards will come. It is a `Button`, so `pending` and
 * `pendingLabel` say a page is on its way.
 */
function TaskColumnLoadMore({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size' | 'block'>) {
  return (
    <Button
      data-slot="task-column-load-more"
      variant="ghost"
      block
      className={cn(
        'h-auto justify-start gap-2 rounded-md border-border-subtle py-3 pr-3 pl-2.5 font-normal text-fg-muted transition-colors hover:border-border hover:text-fg focus-visible:outline-2 focus-visible:outline-ring active:scale-100 [&_svg]:size-3.5',
        className,
      )}
      {...props}
    >
      <ArrowDownIcon aria-hidden />
      {children}
    </Button>
  );
}

/** The hairline between a column's cards (and Load more) and its Add task. */
function TaskColumnDivider({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="task-column-divider"
      role="none"
      className={cn('mx-1 h-px shrink-0 bg-border-subtle', className)}
      {...props}
    />
  );
}

type TaskDueTone = 'default' | 'soon' | 'overdue';

const DUE_INK: Record<TaskDueTone, string> = {
  overdue: 'text-danger',
  soon: 'text-fg',
  default: 'text-fg-muted',
};

type TaskPriority = 'urgent' | 'high' | 'medium' | 'low';

const LIT_BARS: Record<Exclude<TaskPriority, 'urgent'>, number> = { high: 3, medium: 2, low: 1 };
const PRIORITY_INK: Record<TaskPriority, string> = {
  urgent: 'text-danger',
  high: 'text-warning',
  medium: 'text-info',
  low: 'text-fg-muted',
};
const BAR_X = [1.5, 6.5, 11.5] as const;
const BAR_TOP = [9, 5.5, 2] as const;

function PriorityShape({ priority }: { priority: TaskPriority | null }) {
  if (priority === 'urgent') {
    return (
      <path
        fillRule="evenodd"
        d="M4 1h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V4a3 3 0 0 1 3-3ZM7 4h2v5.5H7Zm0 6.75h2v2H7Z"
      />
    );
  }
  if (!priority) return BAR_X.map((x) => <rect key={x} x={x} y={7.25} width={3} height={1.5} rx={0.75} />);
  return BAR_X.map((x, index) => (
    <rect
      key={x}
      x={x}
      y={BAR_TOP[index]}
      width={3}
      height={14 - BAR_TOP[index]}
      rx={1}
      opacity={index < LIT_BARS[priority] ? 1 : 0.3}
    />
  ));
}

/**
 * A task's priority, 16 by 16 on its own grid and sized by the caller
 * (`size-3.5` beside text). With a `label` it is an image that says it;
 * without one it is decoration beside words that do.
 */
function TaskPriorityIcon({
  priority,
  label,
  className,
  ...props
}: React.ComponentProps<'svg'> & { priority: TaskPriority | null; label?: string }) {
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <svg
      data-slot="task-priority-icon"
      data-priority={priority ?? 'none'}
      viewBox="0 0 16 16"
      fill="currentColor"
      className={cn(
        'size-3.5 shrink-0',
        priority ? PRIORITY_INK[priority] : 'text-fg-subtle',
        className,
      )}
      {...a11y}
      {...props}
    >
      {label ? <title>{label}</title> : null}
      <PriorityShape priority={priority} />
    </svg>
  );
}

function TaskCard({
  title,
  notes,
  done = false,
  onToggleDone,
  checkLabel,
  project,
  milestone,
  due,
  dueTone = 'default',
  priority = null,
  priorityLabel,
  session,
  onStart,
  startLabel = 'Start session',
  selected = false,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'title'> & {
  title: React.ReactNode;
  notes?: React.ReactNode;
  done?: boolean;
  onToggleDone?: () => void;
  /** "Mark as done" / "Mark as not done". */
  checkLabel?: string;
  project?: React.ReactNode;
  milestone?: React.ReactNode;
  /** Mono, already formatted ("Oct 10", "Tomorrow", "Oct 7 · 14:00"). */
  due?: React.ReactNode;
  dueTone?: TaskDueTone;
  /** Drawn while the task is open; null draws nothing. */
  priority?: TaskPriority | null;
  /** "Urgent priority": what the icon says to assistive technology. */
  priorityLabel?: string;
  /** A `TaskSessionChip`. */
  session?: React.ReactNode;
  /** Shown on hover while the task has no session and is not done. */
  onStart?: () => void;
  startLabel?: string;
  /** Picked, with others, to act on together. */
  selected?: boolean;
}) {
  const offerStart = Boolean(onStart) && !session && !done;
  const showPriority = priority !== null && !done;
  const hasMeta = Boolean(showPriority || project || milestone || (due && !done));
  return (
    <div
      data-slot="task-card"
      data-done={done || undefined}
      data-selected={selected || undefined}
      aria-selected={selected || undefined}
      className={cn(
        'group/task relative flex cursor-grab gap-2.5 rounded-md border border-border-subtle bg-card py-3 pr-3 pl-2.5 transition-[border-color,background-color] duration-instant ease-standard hover:border-border data-selected:border-ring data-selected:bg-selected-surface',
        className,
      )}
      {...props}
    >
      <Checkbox
        aria-label={checkLabel}
        checked={done}
        onCheckedChange={() => onToggleDone?.()}
        {...dragIgnore}
        className="mt-px cursor-pointer rounded-pill data-checked:border-success data-checked:bg-success"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span
          className={cn(
            'text-sm leading-[1.38] font-medium tracking-[-0.006em] [overflow-wrap:anywhere] text-pretty',
            done ? 'text-fg-muted line-through decoration-fg-subtle' : 'text-fg',
            offerStart && 'pr-6.5',
          )}
        >
          {title}
        </span>
        {notes && !done ? <span className="line-clamp-2 text-xs leading-[1.45] text-fg-muted">{notes}</span> : null}
        {hasMeta ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-fg-muted">
            {showPriority ? <TaskPriorityIcon priority={priority} label={priorityLabel} /> : null}
            {project ? (
              <span className="inline-flex max-w-full min-w-0 items-center gap-[5px] truncate">
                <FolderIcon className="size-3 shrink-0" aria-hidden />
                <span className="truncate">{project}</span>
              </span>
            ) : null}
            {milestone ? (
              <span className="inline-flex max-w-full min-w-0 items-center gap-[5px]">
                <LayersIcon className="size-3 shrink-0" aria-hidden />
                <span className="truncate">{milestone}</span>
              </span>
            ) : null}
            <span className="flex-1" />
            {due && !done ? (
              <span
                data-tone={dueTone}
                className={cn(
                  'figures shrink-0 text-micro',
                  DUE_INK[dueTone],
                )}
              >
                {due}
              </span>
            ) : null}
          </div>
        ) : null}
        {session}
      </div>
      {offerStart ? (
        <button
          type="button"
          aria-label={startLabel}
          title={startLabel}
          onClick={onStart}
          {...dragIgnore}
          className="absolute top-2 right-2 flex size-(--control-h-sm) items-center justify-center rounded-pill bg-hover-surface text-fg-muted opacity-0 transition-[opacity,background-color,color] duration-fast ease-standard group-hover/task:opacity-100 hover:bg-control-hover hover:text-fg focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <PlayIcon className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/**
 * TaskSelectionBar — the board's toolbar while cards are picked: a pill on the
 * popover surface, centred at the foot of the viewport, so the columns do not
 * move when it comes and goes. Under 768px it sits above the rail's tab bar. `count` reads "3 selected"; `children` are the
 * actions (`IconButton`s or `Button`s), the last one usually the way out.
 */
function TaskSelectionBar({
  count,
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  /** "3 selected". */
  count: React.ReactNode;
}) {
  return (
    <div
      role="toolbar"
      data-slot="task-selection-bar"
      className={cn(
        'fixed bottom-[calc(var(--spacing)*20+env(safe-area-inset-bottom))] left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-pill border border-border bg-popover py-1 pr-1 pl-4 shadow-popover md:bottom-6',
        className,
      )}
      {...props}
    >
      <span className="mr-2 text-[13px] font-medium whitespace-nowrap text-fg">{count}</span>
      {children}
    </div>
  );
}

const SKELETON_TITLES = ['w-4/5', 'w-3/5', 'w-[70%]', 'w-1/2'] as const;
const SKELETON_META = ['w-20', 'w-16', 'w-24', 'w-14'] as const;

/**
 * TaskCardSkeleton — a `TaskCard` before the tasks answer: the same bordered
 * card and padding, the round check's place, the title and the meta line as
 * bars at their lines' heights. `index` varies the widths.
 */
function TaskCardSkeleton({ index = 0, className, ...props }: React.ComponentProps<'div'> & { index?: number }) {
  return (
    <div
      aria-hidden
      data-slot="task-card-skeleton"
      className={cn('flex gap-2.5 rounded-md border border-border-subtle bg-card py-3 pr-3 pl-2.5', className)}
      {...props}
    >
      <Skeleton shape="pill" className="mt-px size-4.5 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex h-5 items-center">
          <Skeleton shape="sm" className={cn('h-3 max-w-full', variedWidth(index, SKELETON_TITLES))} />
        </span>
        <span className="flex h-4.5 items-center justify-between gap-2.5">
          <Skeleton shape="sm" className={cn('h-2.5', variedWidth(index, SKELETON_META))} />
          <Skeleton shape="sm" className="h-2.5 w-10" />
        </span>
      </div>
    </div>
  );
}

/**
 * A task's session, in its card: the run state's dot and word, the session
 * in mono, how many more are linked, and the terminal glyph. The whole row
 * opens the session in the console.
 */
function TaskSessionChip({
  state,
  word,
  name,
  more,
  className,
  ...props
}: React.ComponentProps<'button'> & {
  state: StatusState;
  /** "Running", "Needs input" — the caller's translation of `state`. */
  word: React.ReactNode;
  name: React.ReactNode;
  /** Linked sessions past this one; shown as "+N". */
  more?: number;
}) {
  return (
    <button
      type="button"
      data-slot="task-session-chip"
      data-state={state}
      {...dragIgnore}
      className={cn(
        'mt-0.5 flex h-(--control-h-sm) w-full min-w-0 items-center gap-[7px] rounded-sm bg-hover-surface px-2 text-left text-xs text-fg transition-colors duration-instant ease-standard hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-ring',
        className,
      )}
      {...props}
    >
      <StatusDot state={state} density="compact" className="shrink-0 text-xs text-fg-muted">
        {word}
      </StatusDot>
      <span className="min-w-0 flex-1 truncate font-mono text-micro">{name}</span>
      {more ? <span className="figures shrink-0 text-micro text-fg-subtle">+{more}</span> : null}
      <TerminalIcon className="size-3 shrink-0 text-fg-subtle" aria-hidden />
    </button>
  );
}

/**
 * Adding a task at a column's foot: a two-line field on the card with the
 * focus ring, a hint, and ⏎ add · esc cancel. Enter adds; Escape cancels.
 */
function TaskComposer({
  value,
  onValueChange,
  onSubmit,
  onCancel,
  placeholder,
  label,
  hint,
  keys = { add: 'add', cancel: 'cancel' },
  className,
}: {
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onCancel: () => void;
  placeholder?: string;
  /** The field's accessible name ("Task title"). */
  label: string;
  /** Where the task will go ("In XRP Mobile"). */
  hint?: React.ReactNode;
  keys?: { add: string; cancel: string };
  className?: string;
}) {
  return (
    <div
      data-slot="task-composer"
      className={cn(
        'flex flex-col gap-2.5 rounded-md bg-card p-3 shadow-[0_0_0_1px_var(--primary),0_0_0_4px_var(--ring)] motion-safe:animate-appear-fast',
        className,
      )}
    >
      <textarea
        rows={2}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        // biome-ignore lint/a11y/noAutofocus: the composer opens because the reader asked to type.
        autoFocus
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            if (value.trim()) onSubmit(value.trim());
          } else if (event.key === 'Escape') {
            event.preventDefault();
            onCancel();
          }
        }}
        className="resize-none border-0 bg-transparent p-0 text-sm leading-[1.4] font-medium text-fg outline-none placeholder:font-normal placeholder:text-fg-subtle"
      />
      <div className="flex items-center gap-1.5 text-xs text-fg-subtle">
        <span className="min-w-0 truncate">{hint}</span>
        <span className="flex-1" />
        <Kbd>⏎</Kbd>
        {keys.add}
        <Kbd className="ml-1.5">esc</Kbd>
        {keys.cancel}
      </div>
    </div>
  );
}

/** The drag-to-pick rectangle, placed in viewport pixels; it never takes the pointer. */
function TaskMarquee({
  rect,
  className,
  style,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & {
  rect: { left: number; top: number; width: number; height: number };
}) {
  return (
    <div
      data-slot="task-marquee"
      aria-hidden
      className={cn(
        'pointer-events-none fixed z-30 rounded-xs border border-ring bg-[color-mix(in_srgb,var(--ring)_14%,transparent)]',
        className,
      )}
      style={{ ...style, left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      {...props}
    />
  );
}

export { TASK_STATUS_STATE, TaskBoard, TaskCard, TaskCardSkeleton, TaskColumn, TaskColumnAdd, TaskColumnDivider, TaskColumnLoadMore, TaskComposer, TaskMarquee, TaskPriorityIcon, TaskSelectionBar, TaskSessionChip };
export type { TaskDueTone, TaskPriority, TaskStatus };
