'use client';

import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, GitBranchIcon } from 'lucide-react';
import type * as React from 'react';

import { META_GIVES_WAY, ROW_BUTTON_WITH_ACTION, SidebarRow } from '../internal/sidebar-row';
import { cn } from '../lib/utils';
import { dragIgnore, useSortableControl } from './drag';
import { IconButton } from './icon-button';
import { Skeleton } from './skeleton';
import type { StatusState } from './status-dot';
import { variedWidth } from '../internal/varied-width';

function SessionList({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="session-list"
      role="list"
      className={cn('flex flex-col gap-px', className)}
      {...props}
    />
  );
}

/**
 * `rename` swaps the name for a 22px inline input with the primary ring; Enter
 * commits, Escape cancels.
 */
type SessionRename = {
  value: string;
  onValueChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  label?: string;
};

/**
 * A parent row's fold: whether its children are drawn under it, and what a
 * screen reader hears for the toggle ("Show 3 children").
 */
type SessionFold = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
};

/** How far a child row sits in from its parent's: one step per level, at most two. */
const DEPTH_INDENT = ['', 'pl-4', 'pl-8'] as const;

/** Each kind of dot: its colour, and what a screen reader hears when the caller names nothing. */
const ATTENTION = {
  'needs-you': { label: 'Needs input', className: 'bg-warning' },
  done: { label: 'Done', className: 'bg-primary' },
  unread: { label: 'Unread', className: 'bg-primary' },
} as const;

function foldOffset(depth: number): string {
  if (depth === 0) return 'left-1';
  return depth === 1 ? 'left-5' : 'left-9';
}

/**
 * SessionItem — the sidebar row for one orchestrated session. There will be
 * hundreds, so the row is a glyph and a name: the branch icon coloured by run
 * state (green running, amber needs input, red failed, grey otherwise), the
 * name truncated, and a mono age that appears on hover and on the active row.
 * While its agent is at work (`working`) the name breathes like the chat's
 * work in flight (`animate-shimmer`), so a busy session reads as one from
 * the list.
 * A session still provisioning is `pending`: the grey glyph pulses, so a row
 * that joined the list a second ago reads as on its way rather than idle.
 * A row waiting on something says so in a `status` word that stays in the
 * age's place (a deleted session its host has not removed yet).
 * 30px is the floor; tighter and the pointer target gets unreliable in a long
 * list. Rows sit 1px apart in a `SessionList`.
 *
 * While the list is picking rows to act on together, every row takes
 * `selected`: the glyph gives its place to a box, ticked and on the active
 * wash for a picked row, so the list reads as a set of checkboxes without
 * moving a name.
 *
 * A session another session's agent started sits under it, `depth` steps in
 * (16px each). A row with children has a `fold`: a chevron over its glyph,
 * shown on hover and keyboard focus and kept while the row is folded, so the
 * glyph's run state shows the rest of the time and no name moves.
 */
function SessionItem({
  name,
  age,
  status,
  state = 'idle',
  attention,
  attentionLabel,
  working,
  active,
  icon,
  action,
  menuOpen,
  rename,
  selected,
  selectedLabel = 'Selected',
  depth = 0,
  fold,
  rowProps,
  className,
  render,
  nativeButton,
  ...props
}: Omit<ButtonPrimitive.Props, 'children'> & {
  name: string;
  /** Relative age, mono ("2m", "4h"). */
  age?: string;
  /**
   * A word for what the row is waiting on ("Deleting…", "Not deleted"), or a
   * labelled icon for what it is (a hidden session's eye), in the age's place
   * and shown at all times: unlike the age, the reader needs it without
   * pointing at the row. It gives way to the ellipsis like the age.
   */
  status?: React.ReactNode;
  state?: StatusState;
  /**
   * A 7px dot at the row's end, its name set at 600: amber for `needs-you`,
   * blue for `done` and for `unread`, a row the reader marked to come back to.
   * It gives way to the ellipsis like the age.
   */
  attention?: 'needs-you' | 'done' | 'unread';
  /** What a screen reader hears for the dot, in the reader's language; English by default. */
  attentionLabel?: string;
  /** Whether the agent is at work: the name shimmers while it is. */
  working?: boolean;
  active?: boolean;
  /** Replaces the branch glyph. */
  icon?: React.ReactNode;
  /**
   * The row's 20px ellipsis (the trigger of a `DropdownMenu` with Rename, Move
   * to project… and Delete): shown on hover, focus, or while its menu is open
   * (`menuOpen`), and hiding the age while it is.
   */
  action?: React.ReactNode;
  /** Keeps the row lit and the action visible while its menu is open. */
  menuOpen?: boolean;
  rename?: SessionRename;
  /**
   * Whether the row is picked, while the list is selecting; left out when it
   * is not, so the row draws its glyph.
   */
  selected?: boolean;
  /** What a screen reader hears on a picked row. */
  selectedLabel?: string;
  /** How many levels down its tree the row is: 0 for a session nobody's agent started. */
  depth?: number;
  /** A row with children: its chevron, and whether they are shown. */
  fold?: SessionFold;
  /** Props for the row's list item, the box around the button: a sortable row's node (`SortableSessionItem`). */
  rowProps?: React.ComponentProps<'div'>;
}) {
  const withAction = action !== undefined;
  const inRow = withAction || rowProps !== undefined || fold !== undefined || depth > 0;
  const indent = DEPTH_INDENT[Math.min(Math.max(depth, 0), DEPTH_INDENT.length - 1)];

  let trailing: React.ReactNode = null;
  if (status && !rename) {
    trailing = (
      <span
        className={cn(
          'shrink-0 text-[11px] text-fg-muted',
          state === 'failed' && 'text-danger',
          withAction && META_GIVES_WAY,
        )}
      >
        {status}
      </span>
    );
  } else if (age && !rename) {
    trailing = (
      <span
        className={cn(
          'figures shrink-0 text-[11px] text-fg opacity-0 transition-opacity duration-fast group-hover/session:opacity-100 group-data-active/session:opacity-100 group-focus-visible/session:opacity-100',
          withAction && META_GIVES_WAY,
        )}
      >
        {age}
      </span>
    );
  }

  const button = (
    <ButtonPrimitive
      data-slot="session-item"
      data-state={state}
      data-attention={attention}
      data-active={active || undefined}
      data-selected={selected || undefined}
      role={inRow ? undefined : 'listitem'}
      aria-current={active ? 'true' : undefined}
      // A row rendered as a router link is an anchor, not a <button>: Base UI
      // keeps link semantics only when told so, as Button does.
      render={render}
      nativeButton={nativeButton ?? render === undefined}
      className={cn(
        'group/session flex h-[30px] w-full items-center gap-[9px] rounded-nav px-2.5 text-left text-fg outline-none transition-colors duration-fast ease-standard hover:bg-hover-surface focus-visible:outline-2 focus-visible:outline-ring data-active:bg-active-surface data-selected:bg-active-surface [&_svg]:size-3.5 [&_svg]:shrink-0',
        withAction && ROW_BUTTON_WITH_ACTION,
        className,
      )}
      {...props}
    >
      {selected !== undefined ? (
        <span
          data-slot="session-item-check"
          data-checked={selected || undefined}
          className="flex size-3.5 shrink-0 items-center justify-center rounded-xs border-[1.5px] border-border-strong text-white data-checked:border-accent-blue data-checked:bg-accent-blue"
        >
          {selected ? (
            <>
              <CheckIcon aria-hidden className="size-2.5! stroke-[3.5]" />
              <span className="sr-only">{selectedLabel}</span>
            </>
          ) : null}
        </span>
      ) : (
        <span
          aria-hidden
          className={cn(
            'flex shrink-0 text-fg-subtle',
            fold &&
              (fold.open
                ? 'group-hover/row:invisible group-has-focus-visible/row:invisible'
                : 'invisible'),
            state === 'running' && 'text-success',
            state === 'needs-input' && 'text-warning',
            state === 'failed' && 'text-danger',
            state === 'pending' && 'motion-safe:animate-pulse',
          )}
        >
          {icon ?? <GitBranchIcon />}
        </span>
      )}
      {rename ? (
        <input
          type="text"
          value={rename.value}
          aria-label={rename.label ?? 'Session name'}
          autoFocus
          onChange={(event) => rename.onValueChange(event.target.value)}
          onClick={(event) => event.stopPropagation()}
          // A press in the field selects its text; it never moves the row.
          onPointerDown={(event) => event.stopPropagation()}
          onBlur={rename.onCommit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') rename.onCommit();
            if (event.key === 'Escape') rename.onCancel();
          }}
          className="-my-0.5 h-[22px] min-w-0 flex-1 rounded-xs border border-primary bg-card px-1.5 text-[13px] text-fg ring-3 ring-ring outline-none"
        />
      ) : (
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-operate tracking-[-0.009em] group-data-active/session:font-medium group-data-attention/session:font-semibold',
            working && 'motion-safe:animate-shimmer',
          )}
        >
          {name}
        </span>
      )}
      {attention && !rename ? (
        <span
          aria-label={attentionLabel ?? ATTENTION[attention].label}
          className={cn(
            'size-1.75 shrink-0 rounded-pill',
            ATTENTION[attention].className,
            withAction && META_GIVES_WAY,
          )}
        />
      ) : null}
      {trailing}
    </ButtonPrimitive>
  );

  if (!inRow) return button;
  return (
    <SidebarRow
      slot="session-row"
      action={rename ? undefined : action}
      menuOpen={menuOpen}
      {...rowProps}
      className={cn(rowProps?.className, indent)}
    >
      {button}
      {fold && selected === undefined && !rename ? (
        // Over the glyph, outside the row's link: a press folds, never opens or drags the row.
        <IconButton
          {...dragIgnore}
          size="xs"
          shape="square"
          aria-expanded={fold.open}
          aria-label={fold.label}
          data-slot="session-item-fold"
          onClick={() => fold.onOpenChange(!fold.open)}
          className={cn(
            'absolute top-1/2 -translate-y-1/2 rounded-nav focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-3.5',
            foldOffset(depth),
            fold.open &&
              'opacity-0 group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 focus-visible:opacity-100',
          )}
        >
          {fold.open ? <ChevronDownIcon aria-hidden /> : <ChevronRightIcon aria-hidden />}
        </IconButton>
      ) : null}
    </SidebarRow>
  );
}

/**
 * SortableSessionItem — a `SessionItem` the reader can drag: up or down in
 * its project, or into another project's `SortableGroup` (a folded or empty
 * one still takes it). The row is the sortable node and its button the
 * control (`useSortableControl`), so a click or Enter opens the session and
 * a drag past 5px or Space picks it up; its place is the drop slot while it
 * moves. Its drag data carries its `label` and `state`, so a lifted copy
 * draws from the drag alone. It sits in the shell's `DragProvider`; where
 * the order and the project are kept is the app's. `hidden` keeps a row the reader filtered
 * out in its group's order without drawing it.
 */
function SortableSessionItem({
  id,
  disabled,
  hidden,
  ...props
}: Omit<React.ComponentProps<typeof SessionItem>, 'rowProps' | 'disabled' | 'hidden'> & {
  id: string;
  disabled?: boolean;
  hidden?: boolean;
}) {
  const { node, control } = useSortableControl({
    id,
    data: { type: 'session', label: props.name, state: props.state },
    disabled,
  });
  return (
    <SessionItem
      {...props}
      {...control}
      rowProps={{ ...node, hidden, className: cn(node.className, 'rounded-nav') }}
    />
  );
}

const SKELETON_NAMES = ['w-40', 'w-28', 'w-48', 'w-32', 'w-36'] as const;

/**
 * SessionItemSkeleton — a `SessionItem` while the list loads: the row's 30px
 * line, the 14px glyph as a square and the name as a bar at the name's
 * height, with no wash, so a loading list reads as rows of text to come
 * rather than a column of selected rows. `index` varies the name's width.
 */
function SessionItemSkeleton({ index = 0, className, ...props }: React.ComponentProps<'div'> & { index?: number }) {
  return (
    <div
      aria-hidden
      data-slot="session-item-skeleton"
      className={cn('flex h-[30px] items-center gap-[9px] px-2.5', className)}
      {...props}
    >
      <Skeleton shape="sm" className="size-3.5 shrink-0 rounded-xs" />
      <Skeleton shape="sm" className={cn('h-3 max-w-full', variedWidth(index, SKELETON_NAMES))} />
    </div>
  );
}

export { SessionItem, SessionItemSkeleton, SessionList, SortableSessionItem };
export type { SessionFold, SessionRename };
