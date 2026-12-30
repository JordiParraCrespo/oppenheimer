'use client';

import { Button as ButtonPrimitive } from '@base-ui/react/button';
import type * as React from 'react';

import { META_GIVES_WAY, ROW_BUTTON_WITH_ACTION, SidebarRow } from '../internal/sidebar-row';
import { cn } from '../lib/utils';
import { BotAvatar, type BotFaceSpec } from './avatar-picker';
import { useSortableControl } from './drag';
import type { MascotMood } from './mascot';
import { Skeleton } from './skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';
import { variedWidth } from '../internal/varied-width';

function BotList({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="bot-list" role="list" className={cn('flex flex-col gap-px', className)} {...props} />;
}

/**
 * BotItem — an employee in the sidebar, on one line: a 20px square photo
 * (its character's face until it loads, moving when given a `mood`) with a 9px green dot on its corner while
 * the bot is `live`, then the name at 14px, which breathes while it is
 * `working` as a working `SessionItem`'s does (`animate-shimmer`). The last message is the row's
 * tooltip, beside it on hover ("You: …" when it was yours). An unread chat
 * sets the name at 600 with a 7px blue dot at the end; one waiting on the
 * person (`needsInput`: an approval, a question) does the same with an amber
 * dot: both set `data-attention`, which carries the weight. 32px, the nav
 * radius, rows 1px apart in a `BotList`; the open chat's row is a gray wash.
 *
 * The row keeps the sidebar's nav grid (`RoutineItem`, `SessionItem`): its
 * 7px inset and 6px gap put the photo's centre on a 14px glyph's centre and
 * the name on their names' column, so a Bots heading's rows line up with the
 * views above them. The list around it takes the same 12px inset as theirs.
 *
 * `action` is the row's ellipsis, shown on hover the way `SessionItem`'s is,
 * hiding the dots while it shows.
 */
function BotItem({
  name,
  initials,
  image,
  face,
  mood,
  preview,
  live = false,
  working = false,
  unread = false,
  needsInput = false,
  active,
  action,
  menuOpen,
  rowProps,
  className,
  render,
  nativeButton,
  ...props
}: Omit<ButtonPrimitive.Props, 'children'> & {
  name: string;
  initials: string;
  image?: string;
  /** The bot's colour: with no photo, its character's face; without, its initials. */
  face?: BotFaceSpec;
  /** What the character acts out; without it the face is still. */
  mood?: MascotMood;
  /** The last message, shown in the row's tooltip. */
  preview?: React.ReactNode;
  /** The bot is live: the green dot on the photo. */
  live?: boolean;
  /** The bot is at work: the name shimmers, as a working session's does. */
  working?: boolean;
  unread?: boolean;
  /** The bot is waiting on the person (an approval, a question): the amber dot. */
  needsInput?: boolean;
  active?: boolean;
  action?: React.ReactNode;
  menuOpen?: boolean;
  /** Props for the row's list item: a sortable row's node (`SortableBotItem`). */
  rowProps?: React.ComponentProps<'div'>;
}) {
  const withAction = action !== undefined;
  const inRow = withAction || rowProps !== undefined;
  const dot = 'size-1.75 shrink-0 rounded-pill';
  const button = (
    <ButtonPrimitive
      data-slot="bot-item"
      data-active={active || undefined}
      data-working={working || undefined}
      data-unread={unread || undefined}
      data-needs-input={needsInput || undefined}
      data-attention={unread || needsInput || undefined}
      role={inRow ? undefined : 'listitem'}
      aria-current={active ? 'true' : undefined}
      render={render}
      nativeButton={nativeButton ?? render === undefined}
      className={cn(
        'group/bot flex h-8 w-full items-center gap-1.5 rounded-nav px-1.75 text-left text-fg transition-colors duration-fast ease-standard hover:bg-hover-surface focus-visible:outline-2 focus-visible:outline-ring data-active:bg-active-surface data-active:hover:bg-active-surface',
        withAction && ROW_BUTTON_WITH_ACTION,
        className,
      )}
      {...props}
    >
      <span className="relative flex shrink-0">
        <BotAvatar option={{ image, initials }} size={20} face={face} mood={mood} />
        {live ? (
          // The dot's cutout is the row's ground: the sidebar, under the
          // row's own wash when it is hovered, its menu is open, or it is the
          // open chat. The washes are translucent, so they are laid over the
          // sidebar rather than standing in for it.
          <span
            aria-hidden
            className="absolute -right-0.75 -bottom-0.75 flex size-2.25 rounded-pill bg-sidebar p-0.5"
          >
            <span className="absolute inset-0 rounded-pill group-hover/bot:bg-hover-surface group-hover/row:bg-hover-surface group-data-menu-open/row:bg-hover-surface group-data-active/bot:hidden" />
            <span className="absolute inset-0 rounded-pill group-data-active/bot:bg-active-surface" />
            <span className="relative size-full rounded-pill bg-success" />
          </span>
        ) : null}
      </span>
      <span
        className={cn(
          'min-w-0 flex-1 truncate text-[14px] font-medium group-data-attention/bot:font-semibold',
          working && 'motion-safe:animate-shimmer',
        )}
      >
        {name}
      </span>
      {needsInput || unread ? (
        <span className={cn('flex shrink-0 items-center gap-1.5', withAction && META_GIVES_WAY)}>
          {needsInput ? <span aria-label="Needs input" className={cn(dot, 'bg-warning')} /> : null}
          {unread ? <span aria-label="Unread" className={cn(dot, 'bg-primary')} /> : null}
        </span>
      ) : null}
    </ButtonPrimitive>
  );

  const row = preview ? (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent side="right" align="center" sideOffset={8}>
        <span className="line-clamp-3">{preview}</span>
      </TooltipContent>
    </Tooltip>
  ) : (
    button
  );

  if (!inRow) return row;
  return (
    <SidebarRow slot="bot-row" action={action} menuOpen={menuOpen} {...rowProps}>
      {row}
    </SidebarRow>
  );
}

const SKELETON_NAMES = ['w-28', 'w-20', 'w-32', 'w-24'] as const;

/**
 * BotItemSkeleton — a `BotItem` while the list loads: the 20px square and a
 * name's bar on the row's 32px line. `index` varies the name's width.
 */
function BotItemSkeleton({ index = 0, className, ...props }: React.ComponentProps<'div'> & { index?: number }) {
  return (
    <div
      aria-hidden
      data-slot="bot-item-skeleton"
      className={cn('flex h-8 items-center gap-1.5 px-1.75', className)}
      {...props}
    >
      <Skeleton shape="sm" className="size-5 shrink-0 rounded-xs" />
      <Skeleton shape="sm" className={cn('h-3.5', variedWidth(index, SKELETON_NAMES))} />
    </div>
  );
}

/**
 * SortableBotItem — a `BotItem` the reader drags into another group or into
 * another place in its own, on the shell's drag layer the way
 * `SortableSessionItem` moves a session: the row is the sortable node and its
 * button the control, so a click opens the chat and a drag picks it up.
 */
function SortableBotItem({
  id,
  disabled,
  hidden,
  ...props
}: Omit<React.ComponentProps<typeof BotItem>, 'rowProps' | 'disabled' | 'hidden'> & {
  id: string;
  disabled?: boolean;
  hidden?: boolean;
}) {
  const { node, control } = useSortableControl({ id, data: { type: 'bot', label: props.name }, disabled });
  return <BotItem {...props} {...control} rowProps={{ ...node, hidden, className: cn(node.className, 'rounded-nav') }} />;
}

export { BotItem, BotItemSkeleton, BotList, SortableBotItem };
