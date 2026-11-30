import { ChevronRightIcon } from 'lucide-react';
import type * as React from 'react';

import { cn } from '../lib/utils';

/**
 * ActivityPanel — what a bot is doing and what happened under the hood, in a
 * full-height column at the right of its chat, so the chat itself holds only
 * the conversation. After Claude Code on the web's environment panel: a
 * 320px column, a hairline on its left edge, of sections, each a label over
 * a row or two of one shape (icon, words, a value on the right), a hairline
 * between sections. A section with nothing to say is left out by its caller,
 * never drawn empty. A busy section stays a row or two; the full list opens
 * in its place (`ActivityFeed`). It takes the ground of the pane it stands
 * in, which its caller paints.
 */
function ActivityPanel({ className, ...props }: React.ComponentProps<'aside'>) {
  return (
    <aside
      data-slot="activity-panel"
      className={cn(
        'flex h-full w-80 min-w-0 flex-col overflow-y-auto border-l border-border-subtle px-3 py-4 text-fg',
        className,
      )}
      {...props}
    />
  );
}

/** One section: its label, and the rows under it. The hairline above it is drawn for every section but the first. */
function ActivityPanelSection({
  label,
  action,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'section'>, 'title'> & {
  label: React.ReactNode;
  /** A small control on the label's line, at the right (a gear, a close). */
  action?: React.ReactNode;
}) {
  return (
    <section
      data-slot="activity-panel-section"
      className={cn(
        'flex flex-col gap-0.5 [&+&]:mt-3 [&+&]:border-t [&+&]:border-border-subtle [&+&]:pt-3',
        className,
      )}
      {...props}
    >
      <div className="flex min-h-7 items-center gap-2 px-2 pb-0.5">
        <h3 className="m-0 flex-1 truncate text-[13px] font-medium text-fg-muted">{label}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

const ROW =
  'flex min-h-9 w-full min-w-0 items-center gap-3 rounded-md px-2 py-1.5 text-left text-[14px] text-fg [&>svg]:size-4.5 [&>svg]:shrink-0 [&>svg]:text-fg-muted';

/**
 * A row: its icon, its words (truncated), and `detail` on the right in
 * figures. With `onClick` it is a button that opens what it sums up, and
 * says so with a chevron.
 */
function ActivityPanelRow({
  icon,
  detail,
  onClick,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'onClick'> & {
  icon?: React.ReactNode;
  detail?: React.ReactNode;
  onClick?: () => void;
}) {
  const body = (
    <>
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {detail ? (
        <span className="figures flex shrink-0 items-center gap-1.5 text-[12.5px] text-fg-muted">
          {detail}
        </span>
      ) : null}
      {onClick ? <ChevronRightIcon className="size-3.5! text-fg-subtle" aria-hidden /> : null}
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        data-slot="activity-panel-row"
        onClick={onClick}
        className={cn(
          ROW,
          'outline-none transition-colors duration-fast ease-standard hover:bg-hover-surface focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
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

/** A few lines of prose under a label, muted: a recap, a note. */
function ActivityPanelText({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <p
      data-slot="activity-panel-text"
      className={cn('m-0 px-2 pt-0.5 pb-1.5 text-[13px] leading-relaxed text-fg-muted', className)}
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

export { ActivityFeed, ActivityFeedRow, ActivityPanel, ActivityPanelRow, ActivityPanelSection, ActivityPanelText };
