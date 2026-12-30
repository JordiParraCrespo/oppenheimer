import { CircleAlertIcon, TriangleAlertIcon } from 'lucide-react';
import type * as React from 'react';

import { cn } from '../lib/utils';
import { CommandRow, CommandRowList } from './command-row';
import { Skeleton } from './skeleton';
import { variedWidth } from '../internal/varied-width';

type HostCardStatus = 'running' | 'idle' | 'offline';

// Two columns, the dot's and the rest, so the detail lines up with the name
// because it sits in the same column, not by an offset.
// A container, so the card stacks by its own width, wherever it is drawn.
const FRAME = '@container grid grid-cols-[7px_minmax(0,1fr)] gap-x-3.5 rounded-lg border border-border-subtle bg-card pr-4 pl-5';

// The card's own row: side by side or, on a phone, the name over the rest, and
// the actions under the state where they do not fit beside it.
const ROW = 'flex flex-wrap items-center gap-x-3.5 gap-y-2.5 py-4.5 @xl:flex-nowrap';
const DOT = 'mt-6 size-[7px] rounded-pill @xl:mt-0 @xl:self-center';
const IDENTITY = 'flex min-w-0 basis-full flex-col gap-0.75 @xl:flex-1';
const STATE =
  'flex grow flex-wrap items-baseline gap-x-2.5 gap-y-0.75 @xl:min-w-30 @xl:shrink-0 @xl:grow-0 @xl:flex-col @xl:items-end @xl:text-right';

/** What an offline host is holding up, and how to bring it back. */
type HostCardOffline = {
  /** What waits on it: sessions that reconnect on their own, queued runs, a runner out of date. */
  note: React.ReactNode;
  /** The commands to run on the machine, each with its lead line. */
  commands?: { lead?: React.ReactNode; command: string }[];
  /** The one action (a secondary small Check again, `pending` while it looks). */
  action?: React.ReactNode;
  /** Mono, beside the action: the answer ("still offline · checked just now"). */
  actionNote?: React.ReactNode;
};

/**
 * HostCard — one card per host on the Settings page: a status dot on the
 * left (green running, grey idle, a hollow grey ring when offline), the
 * mono name and a meta line (OS, size, region), the runner version at its
 * end, which the line never cuts: a narrow card truncates the other facts
 * first, because the version is what tells a stale runner apart. The state
 * and last-seen on the right in mono, and an ellipsis for the host's menu
 * (Rename, Remove host). On a phone they stack: name, state, actions.
 *
 * `offline` opens the host's detail under a hairline, in the name's column:
 * the note, the commands as `CommandRow`s, and the action with its answer.
 * The console cannot reconnect a runner (the runner dials out), so the card
 * explains and looks again; it never offers to reconnect.
 */
function HostCard({
  name,
  meta,
  runner,
  status,
  state,
  seen,
  action,
  rename,
  offline,
  problems,
  className,
  ...props
}: React.ComponentProps<'div'> & {
  name: React.ReactNode;
  meta?: React.ReactNode;
  /** "runner 0.14.2": ends the meta line, and is never truncated. */
  runner?: React.ReactNode;
  status: HostCardStatus;
  /** "Running · 2 sessions", "Idle", "Offline". */
  state: React.ReactNode;
  /** Mono: "connected", "last seen 2 days ago". */
  seen?: React.ReactNode;
  action?: React.ReactNode;
  /** The inline rename row, drawn where the name is while it is open. */
  rename?: React.ReactNode;
  /** An offline host's detail. */
  offline?: HostCardOffline;
  /** What is wrong with a host that answers: a `HostCardProblems`, or nothing. */
  problems?: React.ReactNode;
}) {
  return (
    <div
      data-slot="host-card"
      data-status={status}
      className={cn(FRAME, className)}
      {...props}
    >
      <span
        aria-hidden
        className={cn(
          DOT,
          status === 'running' && 'bg-success',
          status === 'idle' && 'bg-fg-subtle',
          status === 'offline' && 'border-[1.5px] border-fg-subtle',
        )}
      />
      <div className={ROW}>
        <div className={IDENTITY}>
          {rename ?? <span className="truncate font-mono text-operate text-fg">{name}</span>}
          {meta || runner ? (
            <span className="flex min-w-0 gap-1 text-[12.5px] whitespace-pre text-fg-muted">
              {meta ? (
                <span className="truncate">
                  {meta}
                  {runner ? ' ·' : null}
                </span>
              ) : null}
              {runner ? (
                <span data-slot="host-card-runner" className="shrink-0">
                  {runner}
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
        <div className={STATE}>
          <span className="text-[13px] text-fg">{state}</span>
          {seen ? <span className="figures text-[11.5px] text-fg-subtle">{seen}</span> : null}
        </div>
        {action ? <span className="min-w-0 @xl:shrink-0 [&_button]:text-fg-muted [&_button:hover]:text-fg">{action}</span> : null}
      </div>
      {offline ? (
        <div
          data-slot="host-card-offline"
          className="col-start-2 flex flex-col gap-3.5 border-t border-border-subtle pt-4.5 pb-5"
        >
          <p className="m-0 max-w-[62ch] text-[13px] leading-normal text-fg-muted text-pretty">{offline.note}</p>
          {offline.commands?.length ? (
            <CommandRowList>
              {offline.commands.map((c) => (
                <CommandRow key={c.command} lead={c.lead} command={c.command} />
              ))}
            </CommandRowList>
          ) : null}
          {offline.action || offline.actionNote ? (
            <div className="flex flex-wrap items-center gap-3">
              {offline.action}
              {offline.actionNote ? (
                <span className="figures font-mono text-[11.5px] text-fg-subtle">{offline.actionNote}</span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {problems}
    </div>
  );
}

/** One problem on a host: what it is, what was seen, and what to do about it. */
type HostCardProblem = {
  key: string;
  /** `fail` keeps the host from being used; `warn` does not yet. */
  severity: 'warn' | 'fail';
  /** The severity in a word, for a reader who does not see the icon's color. */
  severityLabel: string;
  title: React.ReactNode;
  /** What the host said, in its own words. */
  detail?: React.ReactNode;
  fix?: React.ReactNode;
};

/**
 * What a host's runner found wrong with it, under a hairline in the card's name
 * column. `note` is a sentence in place of the list, for a check that could not
 * be made; `action` looks again.
 */
function HostCardProblems({
  problems = [],
  note,
  action,
}: {
  problems?: HostCardProblem[];
  note?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div
      data-slot="host-card-problems"
      className="col-start-2 flex flex-col gap-3.5 border-t border-border-subtle pt-4 pb-4.5"
    >
      {problems.length ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {problems.map((problem) => (
            <li key={problem.key} className="grid grid-cols-[14px_minmax(0,1fr)] gap-x-2.5">
              {problem.severity === 'fail' ? (
                <CircleAlertIcon aria-hidden className="mt-0.75 size-3.5 text-destructive" />
              ) : (
                <TriangleAlertIcon aria-hidden className="mt-0.75 size-3.5 text-warning" />
              )}
              <div className="flex max-w-[62ch] min-w-0 flex-col gap-0.75 text-[13px] leading-normal text-pretty">
                <span className="text-fg">
                  <span className="sr-only">{problem.severityLabel}: </span>
                  {problem.title}
                </span>
                {problem.detail ? (
                  <span className="wrap-anywhere text-fg-muted">{problem.detail}</span>
                ) : null}
                {problem.fix ? <span className="wrap-anywhere text-fg">{problem.fix}</span> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {note ? <p className="m-0 max-w-[62ch] text-[13px] leading-normal text-fg-muted text-pretty">{note}</p> : null}
      {action ? <div className="flex">{action}</div> : null}
    </div>
  );
}

const SKELETON_NAMES = ['w-32', 'w-24', 'w-28'] as const;
const SKELETON_METAS = ['w-56', 'w-44', 'w-48'] as const;
const SKELETON_ACTIONS = ['w-27', 'w-18.5'] as const;

/**
 * A card's place while the hosts have not answered: the card's frame and
 * columns, a bar for the dot, the name and meta line, the state and last-seen,
 * and the controls of a host that answers, each at its line's height, so the card that
 * replaces it lands where it stood. `index` varies the widths.
 */
function HostCardSkeleton({ index = 0, className, ...props }: React.ComponentProps<'div'> & { index?: number }) {
  return (
    <div aria-hidden data-slot="host-card-skeleton" className={cn(FRAME, className)} {...props}>
      <Skeleton shape="pill" className={DOT} />
      <div className={ROW}>
        <div className={IDENTITY}>
          <span className="flex h-5 items-center">
            <Skeleton shape="sm" className={cn('h-3', variedWidth(index, SKELETON_NAMES))} />
          </span>
          <span className="flex h-4.5 items-center">
            <Skeleton shape="sm" className={cn('h-2.5 max-w-full', variedWidth(index, SKELETON_METAS))} />
          </span>
        </div>
        <div className={STATE}>
          <span className="flex h-4.75 items-center">
            <Skeleton shape="sm" className="h-2.5 w-16" />
          </span>
          <span className="flex h-4.25 items-center">
            <Skeleton shape="sm" className="h-2 w-20" />
          </span>
        </div>
        <span className="flex min-w-0 flex-wrap items-center gap-2 @xl:shrink-0">
          {SKELETON_ACTIONS.map((label) => (
            <span key={label} className="flex h-(--control-h-sm) items-center rounded-pill bg-control px-(--control-pad-sm)">
              <Skeleton shape="sm" className={cn('h-2.5', label)} />
            </span>
          ))}
          <span className="flex size-(--control-h-sm) shrink-0 items-center justify-center">
            <Skeleton shape="sm" className="size-3.5" />
          </span>
        </span>
      </div>
    </div>
  );
}

export { HostCard, HostCardProblems, HostCardSkeleton };
export type { HostCardOffline, HostCardProblem, HostCardStatus };
