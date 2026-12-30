'use client';

import { ChevronDownIcon, ChevronUpIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react';
import { Button as ButtonPrimitive } from '@base-ui/react/button';
import * as React from 'react';

import { cn } from '../lib/utils';
import { dragIgnore, useSortableControl } from './drag';
import { IconButton } from './icon-button';
import { Skeleton } from './skeleton';

/**
 * The chat's chrome (Chat Components, Header, find and empty state).
 *
 * - `ChatHeader`: 48px: what leads (the sidebar toggle), the title at 14px medium and its `meta` (a branch as a mono
 *   pill, a role in muted ink), the run state, the view `tabs` (Chat ·
 *   View · Stats), then the actions (open in, terminal, diff, panels).
 * - `ChatFloatingHead` · `ChatFace`: a bot's chat has no bar: its 76px face
 *   (68px on a phone) stands centred over the messages, which scroll under
 *   it, its name and state on a pill across its foot, a round button in each
 *   corner.
 * - `ChatHeaderTag`: the 22px mono pill beside the title (a branch).
 * - `ChatTabStrip` · `ChatTab`: open things as tabs on the 28px rung, each with its
 *   mark and the dot of what it needs from the reader; the shown one lit on
 *   the card inside a hairline, the rest flat, a close on each.
 *   `ChatTabSkeleton` stands for a tab whose name is still loading, and
 *   `SortableChatTab` makes the tab inside it one the reader can drag.
 * - `ThreadFindBar`: ⌘F, floating top-right over the header: a 44px pill
 *   field with the close, and once there is a query, a row under it with
 *   previous, next and "2 / 7 results".
 * - `ChatEmptyState`: an empty thread: the statement at 34px display, the
 *   composer, and under it the tray of what the run will use (project,
 *   environment, branch), each a quiet `ChatTrayButton`. Centred, it opens a
 *   new bot's chat over the templates it can start from.
 */
function ChatHeader({
  leading,
  title,
  meta,
  status,
  tabs,
  actions,
  className,
}: {
  leading?: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  /** The run state: a pulsing `StatusDot` and its word. */
  status?: React.ReactNode;
  tabs?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      data-slot="chat-header"
      className={cn('flex h-12 shrink-0 items-center gap-2.5 bg-canvas pr-2.5 pl-3.5', className)}
    >
      {leading}
      <span className="flex min-w-0 flex-1 items-center gap-2">
        {/* A strip of tabs for a title fills the bar, so its tabs size against the bar and not their names. */}
        <span className="truncate text-[14px] font-medium text-fg has-[>[data-slot=chat-tab-strip]]:flex-1">{title}</span>
        {meta}
      </span>
      {status ? <span className="flex shrink-0 items-center gap-1.5 text-[12.5px] text-fg-muted">{status}</span> : null}
      {/* What closes the bar, one group so a bar of tabs can keep it one width on every page. */}
      <span data-slot="chat-header-end" className="flex shrink-0 items-center justify-end gap-2.5 empty:hidden">
        {tabs}
        {actions ? <span className="flex shrink-0 items-center gap-0.5">{actions}</span> : null}
      </span>
    </header>
  );
}

/**
 * The head of a chat with no bar: `children` (a `ChatFace`) centred over the
 * messages, `leading` and `actions` (`IconButton`s, `floating`) in the
 * corners. It goes in the chat's own box, over its scroller, which leaves room
 * for it at its top and fades what passes under it (`fade-under-head`). Only
 * its controls take the pointer.
 */
function ChatFloatingHead({
  leading,
  actions,
  className,
  children,
}: {
  leading?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <header
      data-slot="chat-floating-head"
      className={cn(
        'pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[1fr_minmax(0,auto)_1fr] items-start gap-2 px-3.5 pt-3 max-md:px-2.5 [&>*>*]:pointer-events-auto',
        className,
      )}
    >
      <span className="flex pt-0.5 max-md:-mt-0.5 max-md:pt-0">{leading}</span>
      <span className="flex min-w-0 justify-center">{children}</span>
      <span className="flex justify-end gap-1.5 pt-0.5 max-md:-mt-0.5 max-md:pt-0">{actions}</span>
    </header>
  );
}

/**
 * Who the chat is with, centred over it: the face (`avatar`, a 76px
 * `BotAvatar`), and across its foot a pill with the name and `status`, a dot
 * whose words are for a screen reader. Pressed, it opens what there is to know
 * and to change about the bot, so it is one button with `aria-expanded`.
 */
function ChatFace({
  avatar,
  status,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'button'>, 'type'> & {
  avatar: React.ReactNode;
  status?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-slot="chat-face"
      className={cn(
        'group/face flex max-w-full min-w-0 flex-col items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-chat-ground',
        className,
      )}
      {...props}
    >
      <span className="flex transition-transform duration-fast ease-standard motion-safe:group-hover/face:scale-[1.04]">
        {avatar}
      </span>
      <span className="relative -mt-2.75 flex h-6.75 max-w-full items-center gap-1.5 rounded-pill bg-popover px-2.75 text-[13.5px] font-semibold text-fg shadow-float">
        {status}
        <span className="truncate">{children}</span>
      </span>
    </button>
  );
}

/** The face and its pill while the bot is read, in their places. */
function ChatFaceSkeleton() {
  return (
    <span aria-hidden data-slot="chat-face-skeleton" className="flex flex-col items-center">
      {/* A block stands in here: the face is one square picture. */}
      <Skeleton shape="face" className="size-19 max-md:size-17" />
      <span className="relative -mt-2.75 flex h-6.75 items-center rounded-pill bg-popover px-2.75 shadow-float">
        <Skeleton shape="sm" className="h-3 w-14" />
      </span>
    </span>
  );
}

function ChatHeaderTag({ icon, className, children }: { icon?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <span
      data-slot="chat-header-tag"
      className={cn(
        'inline-flex h-5.5 shrink-0 items-center gap-1.25 rounded-pill bg-hover-surface px-2 font-mono text-[11px] text-fg-muted [&_svg]:size-3',
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

function ChatTabStrip({
  onNew,
  newLabel = 'New tab',
  label,
  navigation = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'nav'>, 'ref' | 'role'> & {
  onNew?: () => void;
  newLabel?: string;
  /**
   * What the strip holds, for a screen reader ("Open sessions"). The strip's
   * ground is the bar's; a bar that is not the canvas names its colour in
   * `--chat-tab-ground`, so a dot's cutout on a flat tab matches it.
   */
  label?: string;
  /**
   * The tabs are links to pages (`ChatTab`'s `render`), not panels of this
   * view: the strip is a `nav` and the shown one is the current page.
   */
  navigation?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const Strip = navigation ? 'nav' : 'div';
  const ref = React.useRef<HTMLElement>(null);
  // The shown tab is scrolled into the strip whenever the strip's tabs
  // change: a strip drawn afresh (a new page) starts at its left edge, and
  // tabs that arrive after it (a list that answers late) can push the shown
  // one past its right. Only the strip scrolls, never the page around it.
  React.useEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const reveal = () => {
      const tab = strip.querySelector<HTMLElement>('[data-slot="chat-tab"][data-active]');
      if (!tab) return;
      const tabBox = tab.getBoundingClientRect();
      const stripBox = strip.getBoundingClientRect();
      if (tabBox.right > stripBox.right) strip.scrollLeft += tabBox.right - stripBox.right;
      else if (tabBox.left < stripBox.left) strip.scrollLeft -= stripBox.left - tabBox.left;
    };
    reveal();
    const watch = new MutationObserver(reveal);
    watch.observe(strip, { childList: true, subtree: true, attributeFilter: ['data-active'] });
    return () => watch.disconnect();
  }, []);
  return (
    <Strip
      ref={ref as React.Ref<HTMLDivElement>}
      data-slot="chat-tab-strip"
      role={navigation ? undefined : 'tablist'}
      aria-label={label}
      className={cn('flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]', className)}
      {...props}
    >
      {children}
      {onNew ? (
        <IconButton variant="quiet" size="sm" aria-label={newLabel} onClick={onNew} className="ml-0.5 shrink-0">
          <PlusIcon />
        </IconButton>
      ) : null}
    </Strip>
  );
}

/**
 * The drag contract of the `SortableChatTab` around a tab, which its frame
 * and its link wear, and where the tab tells it the name it draws.
 */
const TabSort = React.createContext<
  | (ReturnType<typeof useSortableControl> & {
      setName: (name: string | undefined) => void;
      onContextMenu?: (event: React.MouseEvent) => void;
    })
  | null
>(null);

/**
 * Makes the `ChatTab` (or `ChatTabSkeleton`) inside it a sortable item, on
 * the drag layer: put the tabs in a horizontal `SortableGroup` inside a
 * `DragProvider`, in the strip. A click or Enter still opens the tab, a drag
 * past 5px or Space picks it up; its own place is the drop slot, the lifted
 * copy is the provider's `overlay` (a plain `ChatTab`, outside this), and
 * the neighbours slide. Its close never picks it up, and on a touch screen
 * a swipe along the strip scrolls it rather than dragging. It draws nothing of its own, so the strip's
 * spacing and hairlines are the tabs' as ever. A drag is announced by the
 * name the tab draws (its text), or `label`. Where the order is kept is
 * the app's. `onContextMenu` is a right-click anywhere on the tab, its close
 * included: the app's own menu for it, in place of the browser's.
 */
function SortableChatTab({
  id,
  label,
  onContextMenu,
  children,
}: {
  id: string;
  label?: string;
  onContextMenu?: (event: React.MouseEvent) => void;
  children: React.ReactNode;
}) {
  // A screen reader hears the name the tab draws, unless the caller names it.
  const [name, setName] = React.useState<string>();
  const sortable = useSortableControl({ id, data: { type: 'chat-tab', label: label ?? name } });
  return (
    <TabSort.Provider value={{ ...sortable, setName, onContextMenu }}>{children}</TabSort.Provider>
  );
}

/** Each kind of dot on a tab's mark, and what a screen reader hears when the caller names nothing. */
const TAB_ATTENTION = {
  'needs-you': { label: 'Needs input', className: 'bg-warning' },
  done: { label: 'Done', className: 'bg-primary' },
  unread: { label: 'Unread', className: 'bg-primary' },
} as const;

/**
 * A tab's frame: one width that shrinks to fit the strip, on the small rung
 * (the bar of tabs points it at the medium one), the shown one lit on its card
 * inside a hairline, and a hairline between two tabs that are not shown.
 */
const TAB_FRAME = cn(
  'group/tab relative flex h-(--control-h-sm) min-w-24 shrink basis-40 items-center gap-2.5 rounded-sm border border-transparent pr-1 pl-3 text-sm text-fg-muted transition-colors duration-fast',
  'data-active:border-border-subtle data-active:bg-(--chat-tab-lit) data-active:font-medium data-active:text-fg',
  "not-first:before:absolute not-first:before:top-1/2 not-first:before:-translate-y-1/2 not-first:before:-left-0.75 not-first:before:h-3.5 not-first:before:w-px not-first:before:bg-border-subtle not-first:before:content-['']",
  'data-active:before:hidden [[data-active]+&]:before:hidden',
);

/**
 * One open thing in a `ChatTabStrip`: its mark, its name, its close. Every
 * tab is the same width whatever its name, the way a browser's are: 160px
 * while the strip has room, then all shrinking alike down to 96px as more
 * open, past which the strip scrolls; so lighting a tab never moves the
 * strip. The close of a tab not shown takes no room until it is hovered or
 * focused, so a narrow tab keeps its name. The shown one is lit, on the card inside a hairline, so on a strip that
 * stands on the recessed ground it reads as part of the page under it; the rest are flat on the
 * strip's ground with a hairline between two of them. A long name fades out (`fade-end`) rather than
 * ending in an ellipsis; a name that fits ends before the fade. What it needs from the reader is a dot on its mark (amber
 * `needs-you`, blue `done` and `unread`, as a sidebar row draws them), work
 * in flight its name's shimmer. With `render` (a router `Link`) it is a link
 * to a page, in a strip that is `navigation`.
 */
function ChatTab({
  icon,
  attention,
  attentionLabel,
  working = false,
  active = false,
  onClose,
  closeLabel = 'Close tab',
  render,
  title,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'button'>, 'type'> & {
  /** The mark before the name: an agent's, a bot's face, a glyph. */
  icon?: React.ReactNode;
  attention?: keyof typeof TAB_ATTENTION;
  attentionLabel?: string;
  /** Whether what the tab holds is at work: the name shimmers while it is. */
  working?: boolean;
  active?: boolean;
  onClose?: () => void;
  closeLabel?: string;
  /** What the tab is: a link (`<Link to=… />`) instead of a button. */
  render?: React.ReactElement;
}) {
  const sortable = React.useContext(TabSort);
  const setName = sortable?.setName;
  const name = typeof children === 'string' ? children : undefined;
  // Tells the `SortableChatTab` around it the name a drag of it is announced by.
  React.useEffect(() => setName?.(name), [setName, name]);
  return (
    <span
      data-slot="chat-tab"
      data-active={active || undefined}
      title={title}
      {...sortable?.node}
      onContextMenu={sortable?.onContextMenu}
      className={cn(
        TAB_FRAME,
        'hover:bg-hover-surface hover:text-fg hover:before:hidden [:hover+&]:before:hidden',
        sortable?.node.className,
        // On a touch screen a swipe along the strip scrolls it rather than lifting the tab.
        sortable && 'touch-pan-x',
        className,
      )}
    >
      <ButtonPrimitive
        role={render ? undefined : 'tab'}
        aria-selected={render ? undefined : active}
        aria-current={render && active ? 'page' : undefined}
        render={render}
        nativeButton={render === undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-2 text-current no-underline focus-visible:underline focus-visible:-outline-offset-2"
        {...props}
        {...sortable?.control}
      >
        {icon || attention ? (
          <span className="relative flex shrink-0 [&_svg]:size-3.5">
            {icon}
            {attention ? (
              <span
                role="img"
                aria-label={attentionLabel ?? TAB_ATTENTION[attention].label}
                className={cn(
                  'absolute -top-0.75 -right-0.75 size-1.75 rounded-pill ring-2 ring-(--chat-tab-ground) group-data-active/tab:ring-(--chat-tab-lit)',
                  !icon && 'static',
                  TAB_ATTENTION[attention].className,
                )}
              />
            ) : null}
          </span>
        ) : null}
        <span
          className={cn(
            'fade-end min-w-0 flex-1 overflow-hidden text-left whitespace-nowrap',
            working && 'motion-safe:animate-shimmer',
          )}
        >
          {children}
        </span>
      </ButtonPrimitive>
      {onClose ? (
        <IconButton
          variant="quiet"
          size="xs"
          aria-label={closeLabel}
          onClick={onClose}
          {...(sortable ? dragIgnore : {})}
          className="hidden group-focus-within/tab:flex group-hover/tab:flex group-data-active/tab:flex"
        >
          <XIcon />
        </IconButton>
      ) : null}
    </span>
  );
}

/**
 * A tab whose name has not arrived yet (its list is still loading), on the
 * tab's own frame, so the strip has its tabs' widths from the first paint
 * and nothing moves when the name lands. `active` when it stands for the
 * page on screen.
 */
function ChatTabSkeleton({ active = false, className }: { active?: boolean; className?: string }) {
  // In a sortable strip a placeholder is a tab like the others: it holds its slot and drags by its frame.
  const sortable = React.useContext(TabSort);
  return (
    <span
      data-slot="chat-tab"
      data-active={active || undefined}
      aria-hidden
      {...sortable?.node}
      className={cn(TAB_FRAME, sortable?.node.className, sortable && 'touch-pan-x', className)}
    >
      <Skeleton shape="sm" className="size-3.5 shrink-0" />
      <Skeleton className="h-2.5 w-20 min-w-0" />
    </span>
  );
}

type ThreadFindLabels = { placeholder: string; close: string; previous: string; next: string; results: (n: number, total: number) => string };

function ThreadFindBar({
  value,
  onValueChange,
  current,
  total,
  onPrevious,
  onNext,
  onClose,
  labels,
  className,
}: {
  value: string;
  onValueChange: (value: string) => void;
  /** The match in view, from 1. */
  current?: number;
  total?: number;
  onPrevious?: () => void;
  onNext?: () => void;
  onClose: () => void;
  labels?: Partial<ThreadFindLabels>;
  className?: string;
}) {
  const label = {
    placeholder: 'Search chat…',
    close: 'Close find',
    previous: 'Previous match',
    next: 'Next match',
    results: (n: number, t: number) => `${n} / ${t} results`,
    ...labels,
  };
  return (
    <div
      data-slot="thread-find-bar"
      role="search"
      className={cn('w-80 overflow-hidden rounded-xl border border-border-subtle bg-card shadow-popover', className)}
    >
      <div className="flex h-11 items-center gap-2.5 pr-2.5 pl-4 text-[14px]">
        <SearchIcon aria-hidden className="size-3.75 shrink-0 text-fg-subtle" />
        <input
          type="search"
          value={value}
          autoFocus
          aria-label={label.placeholder}
          placeholder={label.placeholder}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose();
            if (event.key === 'Enter') (event.shiftKey ? onPrevious : onNext)?.();
          }}
          className="min-w-0 flex-1 border-0 bg-transparent text-fg outline-none placeholder:text-fg-subtle [&::-webkit-search-cancel-button]:hidden"
        />
        <span aria-hidden className="h-4.5 w-px bg-border" />
        <IconButton size="sm" aria-label={label.close} onClick={onClose}>
          <XIcon />
        </IconButton>
      </div>
      {value !== '' ? (
        <div className="flex items-center justify-between border-t border-border-subtle px-3 py-1.5">
          <span className="flex gap-0.5">
            <IconButton size="sm" aria-label={label.previous} disabled={!total} onClick={onPrevious}>
              <ChevronUpIcon />
            </IconButton>
            <IconButton size="sm" aria-label={label.next} disabled={!total} onClick={onNext}>
              <ChevronDownIcon />
            </IconButton>
          </span>
          <span role="status" className="figures font-mono text-[12px] text-fg-muted">
            {label.results(total ? (current ?? 1) : 0, total ?? 0)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function ChatEmptyState({
  title,
  tray,
  align = 'start',
  className,
  children,
}: {
  title: React.ReactNode;
  /** `center`: the statement centred over what follows, 24px apart (a new bot). */
  align?: 'start' | 'center';
  /** `ChatTrayButton`s under the composer. */
  tray?: React.ReactNode;
  className?: string;
  /** The composer, or what to start from. */
  children: React.ReactNode;
}) {
  return (
    <div
      data-slot="chat-empty-state"
      data-align={align}
      className={cn('flex w-full flex-col', align === 'center' ? 'gap-6' : 'gap-3.5', className)}
    >
      <h2
        className={cn(
          'm-0 font-display text-[34px] leading-[1.1] font-semibold tracking-[-0.022em] text-balance text-fg',
          align === 'center' && 'text-center',
        )}
      >
        {title}
      </h2>
      {children}
      {tray ? <div className="flex flex-wrap gap-0.5 text-[13px]">{tray}</div> : null}
    </div>
  );
}

/** A quiet 28px pill in the empty thread's tray: a glyph, the value, a chevron. */
function ChatTrayButton({
  icon,
  mono = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'button'>, 'type'> & { icon?: React.ReactNode; mono?: boolean }) {
  return (
    <button
      type="button"
      data-slot="chat-tray-button"
      className={cn(
        'inline-flex h-(--control-h-sm) items-center gap-1.5 rounded-pill px-2.5 text-[13px] text-fg outline-none transition-colors duration-fast hover:bg-hover-surface focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-hover-surface [&_svg]:size-3.5 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    >
      {icon ? <span className="flex text-fg-muted">{icon}</span> : null}
      <span className={cn(mono && 'font-mono text-[12px]')}>{children}</span>
      <ChevronDownIcon aria-hidden className="size-3! text-fg-subtle" />
    </button>
  );
}

export {
  ChatEmptyState,
  ChatFace,
  ChatFaceSkeleton,
  ChatFloatingHead,
  ChatHeader,
  ChatHeaderTag,
  ChatTab,
  ChatTabSkeleton,
  ChatTabStrip,
  ChatTrayButton,
  SortableChatTab,
  ThreadFindBar,
};
export type { ThreadFindLabels };
