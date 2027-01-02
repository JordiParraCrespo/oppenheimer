import { useRender } from '@base-ui/react/use-render';
import { ChevronRightIcon } from 'lucide-react';
import type * as React from 'react';

import { cn } from '../lib/utils';
import { Button } from './button';
import { Disclosure, DisclosurePanel, DisclosureTrigger } from './disclosure';

/**
 * ActivityPanel — who a bot is and what it is doing, in a full-height column
 * at the right of its chat, so the chat itself holds only the conversation:
 * its face, name and state (`ActivityPanelHead`), then sections that fold,
 * each a heading over rows of one shape (an icon on a tile, a name, up to two
 * quieter lines under it). A section with nothing to say is left out by its
 * caller, never drawn empty; a long one ends in a way to all of it
 * (`ActivityPanelMore`). The sections stand in an `ActivityPanelBody`, which
 * alone scrolls, so who the bot is and the tabs stay in sight; only a window
 * too short to hold both (under 520px) scrolls the whole panel. It takes the ground of the pane it stands in, which
 * its caller paints.
 */
function ActivityPanel({ className, ...props }: React.ComponentProps<'aside'>) {
  return (
    <aside
      data-slot="activity-panel"
      className={cn(
        'no-scrollbar flex h-full w-88 min-w-0 flex-col gap-5 overflow-hidden border-l border-border-subtle px-4 pt-3 text-fg [@media(max-height:519px)]:overflow-y-auto',
        className,
      )}
      {...props}
    />
  );
}

/**
 * What the panel lists, under its head and tabs: the part that scrolls. It
 * reaches the panel's edges, so a row's focus ring is not cut, and draws no
 * scrollbar, as the sidebar's lists do: a bar takes width, and the rows would
 * move when the list grows past the panel. Give it a `key` per tab, so each opens at its top.
 */
function ActivityPanelBody({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="activity-panel-body"
      className={cn(
        'no-scrollbar -mx-4 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pb-6 [@media(max-height:519px)]:flex-none [@media(max-height:519px)]:overflow-visible',
        className,
      )}
      {...props}
    />
  );
}

/**
 * The panel's top: the bot's face with its edit control on the corner, its
 * name, and one line of state. `leading` stands at the top left (its menu),
 * `action` at the top right (a close).
 */
function ActivityPanelHead({
  avatar,
  edit,
  name,
  status,
  leading,
  action,
  className,
  ...props
}: Omit<React.ComponentProps<'header'>, 'children'> & {
  avatar: React.ReactNode;
  edit?: React.ReactNode;
  name: React.ReactNode;
  status?: React.ReactNode;
  leading?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <header
      data-slot="activity-panel-head"
      className={cn('relative -mb-1 flex shrink-0 flex-col items-center pt-3.5', className)}
      {...props}
    >
      {/* In the corners, beside the face and not over it. */}
      <div className="absolute -inset-x-1 top-0 z-10 flex items-center">
        {leading}
        <span className="ml-auto flex">{action}</span>
      </div>
      <div className="relative">
        {avatar}
        {edit ? (
          <span className="absolute -right-2.25 -bottom-1.75 flex">{edit}</span>
        ) : null}
      </div>
      <h2 className="m-0 mt-3 max-w-full truncate text-h3 font-semibold">
        {name}
      </h2>
      {/* Its line is kept while the state is read, so what is under it never moves. */}
      <div className="flex min-h-5.25 max-w-full items-center text-[14px] text-fg-muted">{status}</div>
    </header>
  );
}

/**
 * One section: its heading, which folds it, and the rows under it. `action`
 * stands at the heading's right: a small `IconButton` that adds to it.
 */
function ActivityPanelSection({
  label,
  action,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Disclosure>, 'title'> & { label: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Disclosure defaultOpen data-slot="activity-panel-section" className={className} {...props}>
      <div className="flex items-center gap-1">
        <DisclosureTrigger className="min-h-(--control-h-sm) min-w-0 flex-1 px-1">
          <span className="text-[15px]">{label}</span>
        </DisclosureTrigger>
        {action}
      </div>
      <DisclosurePanel className="mt-1 gap-0.5">{children}</DisclosurePanel>
    </Disclosure>
  );
}

const ROW = 'flex w-full min-w-0 items-start gap-3 rounded-md px-1 py-2 text-left';

/**
 * A row: its icon on a tile, its name, and under it `note` (what it is doing,
 * when it runs) and `detail` (its time, how often), each a line. With
 * `onClick` the whole row is a button that opens the thing, and with `render`
 * a link to it. `opens` draws the chevron that says there is more behind it.
 * `expanded` makes it the head of what its caller draws under it
 * (`ActivityPanelUnder`): open, its lines are said whole.
 */
function ActivityPanelRow({
  icon,
  detail,
  note,
  tone = 'default',
  opens = false,
  expanded,
  buttonRef,
  onClick,
  render,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'onClick'> & {
  icon?: React.ReactNode;
  detail?: React.ReactNode;
  note?: React.ReactNode;
  /** `danger` for a failure: the icon goes red. */
  tone?: 'default' | 'danger';
  opens?: boolean;
  expanded?: boolean;
  /** The button an `onClick` row is, for a caller that hands the focus back to it. */
  buttonRef?: React.Ref<HTMLButtonElement>;
  onClick?: () => void;
  render?: useRender.RenderProp;
}) {
  const line = expanded ? 'text-pretty wrap-anywhere' : 'truncate';
  const body = (
    <>
      {icon ? (
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-sm bg-hover-surface [&>svg]:size-4.5',
            tone === 'danger' ? 'text-danger' : 'text-fg-muted',
          )}
        >
          {icon}
        </span>
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 self-center">
        <span className={cn('text-[14px] leading-snug text-fg', expanded ? 'wrap-anywhere' : 'line-clamp-2')}>{children}</span>
        {note ? <span className={cn('text-[13px] text-fg-muted', line)}>{note}</span> : null}
        {detail ? <span className={cn('text-[12.5px] text-fg-subtle', line)}>{detail}</span> : null}
      </span>
      {opens ? <ChevronRightIcon aria-hidden className="size-4.5 shrink-0 self-center text-fg-subtle" /> : null}
    </>
  );
  const pressed = cn(
    ROW,
    'text-inherit no-underline outline-none transition-colors duration-fast ease-standard hover:bg-hover-surface focus-visible:ring-2 focus-visible:ring-ring',
    className,
  );
  const link = useRender({
    render,
    defaultTagName: 'a',
    enabled: render !== undefined,
    props: { className: pressed, children: body },
    state: { slot: 'activity-panel-row' },
  });
  if (link) return link;
  if (onClick) {
    return (
      <button
        ref={buttonRef}
        type="button"
        data-slot="activity-panel-row"
        aria-expanded={expanded}
        onClick={onClick}
        className={pressed}
      >
        {body}
      </button>
    );
  }
  return (
    <div data-slot="activity-panel-row" className={cn(ROW, className)} {...props}>
      {body}
    </div>
  );
}

/** What an `expanded` row holds, level with its name: its buttons in a row (`ActivityPanelActions`), then the rest of it. */
function ActivityPanelUnder({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="activity-panel-under"
      className={cn('flex min-w-0 flex-col gap-3 pt-1 pr-1 pb-2.5 pl-13 text-[13px] text-fg-muted', className)}
      {...props}
    />
  );
}

/** The buttons of an expanded row, all `sm` (`secondary`, red for what deletes), drawn tighter so that four stand in one line; longer words wrap. */
function ActivityPanelActions({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="activity-panel-actions" className={cn('flex flex-wrap gap-1.5 [&>button]:px-2.5', className)} {...props} />;
}

/**
 * One thing the panel sets: its icon and name over the control that sets it,
 * which takes the panel's width (a `SegmentedControl`). The name unfolds what
 * the choice is made of (`children`), and `summary` says at its right, while
 * that is folded, what the control cannot: a word or two, as the name keeps its one line.
 */
function ActivityPanelChoice({
  icon,
  label,
  summary,
  control,
  triggerRef,
  children,
  className,
}: {
  icon: React.ReactNode;
  label: React.ReactNode;
  summary?: React.ReactNode;
  control: React.ReactNode;
  /** The name's button, for a caller that hands the focus back to it. */
  triggerRef?: React.Ref<HTMLButtonElement>;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Disclosure data-slot="activity-panel-choice" className={cn('px-1 py-2', className)}>
      <DisclosureTrigger ref={triggerRef} summary={summary} className="py-0.5">
        <span className="flex items-center gap-2.5 text-[14px] leading-5 whitespace-nowrap [&>svg]:size-4.5 [&>svg]:text-fg-muted">
          {icon}
          {label}
        </span>
      </DisclosureTrigger>
      <div className="mt-1.5 flex flex-col">{control}</div>
      <DisclosurePanel className="mt-1.5">{children}</DisclosurePanel>
    </Disclosure>
  );
}

/** The way to all of a section, centred under its rows: a `Button`, or a link through `render`. */
function ActivityPanelMore({ className, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <Button variant="ghost" size="sm" className={cn('mt-1 self-center', className)} {...props} />
  );
}

/** A few lines of prose under a label, muted: a recap, a note. */
function ActivityPanelText({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <p
      data-slot="activity-panel-text"
      className={cn('m-0 px-1 pt-0.5 pb-1.5 text-[13px] leading-relaxed text-fg-muted', className)}
      {...props}
    />
  );
}

/**
 * ActivityFeed — the full list a panel's row opens, newest first: one row
 * per thing that reached the bot, a hairline between rows.
 */
function ActivityFeed({ className, ...props }: React.ComponentProps<'ol'>) {
  return (
    <ol
      data-slot="activity-feed"
      className={cn('m-0 flex list-none flex-col p-0 [&>li+li]:border-t [&>li+li]:border-border-subtle', className)}
      {...props}
    />
  );
}

/**
 * One thing in the feed: its icon and what it was on the first line, with
 * its time at the right; under them what came of it (`outcome`, a
 * `StatusDot` in its compact density reads best) and a way to open the
 * thing (`action`).
 */
function ActivityFeedRow({
  icon,
  time,
  outcome,
  action,
  tone = 'default',
  className,
  children,
  ...props
}: React.ComponentProps<'li'> & {
  icon?: React.ReactNode;
  time?: React.ReactNode;
  outcome?: React.ReactNode;
  action?: React.ReactNode;
  /** `danger` for a failure: the icon goes red. */
  tone?: 'default' | 'danger';
}) {
  return (
    <li
      data-slot="activity-feed-row"
      data-tone={tone}
      className={cn('flex min-w-0 gap-3 px-4 py-3', className)}
      {...props}
    >
      {icon ? (
        <span className="flex h-5 shrink-0 items-center text-fg-muted in-data-[tone=danger]:text-danger [&>svg]:size-4">
          {icon}
        </span>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[13.5px] text-fg">{children}</span>
          {time ? <span className="figures shrink-0 text-[12px] text-fg-subtle">{time}</span> : null}
        </div>
        {outcome || action ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-fg-muted">
            {outcome}
            {action}
          </div>
        ) : null}
      </div>
    </li>
  );
}

export { ActivityFeed, ActivityFeedRow, ActivityPanel, ActivityPanelActions, ActivityPanelBody, ActivityPanelChoice, ActivityPanelHead, ActivityPanelMore, ActivityPanelRow, ActivityPanelSection, ActivityPanelText, ActivityPanelUnder };
