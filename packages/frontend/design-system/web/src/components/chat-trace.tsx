'use client';

import { LoaderIcon } from 'lucide-react';
import * as React from 'react';

import { Fold, FoldPanel, FoldTrigger } from '../internal/fold';
import { cn } from '../lib/utils';

/**
 * What an agent did, in a bot's chat and in a session's alike: a trace, a
 * line per call at 13px in subtle ink, under the reply's 15px so the work
 * never competes with the answer. One icon, one text size and one baseline:
 * only a command and the facts after the words are mono, at 12px, and only
 * the word that says a call failed, and why, are red.
 *
 * - `Trace`: the steps of one run of work, a list.
 * - `TraceGroup`: several steps made together, folded into one line with a
 *   step's 14px glyph ("Used 5 tools", "1 failed" in red after it); open,
 *   its `TraceStep`s hang from a hairline under that glyph, each as it reads
 *   alone, their glyphs under the summary's first letter. A run of read-only
 *   steps is "Explored" with what it read in `detail` ("Read session ·
 *   Listed hosts"). `live` is a group still at work (subagents), its glyph a
 *   spinner.
 * - `TraceStep`: one step, 28px: the 14px glyph, its title with its `target`
 *   after it, `failed` in red, a mono `meta` ("14 results", a `DiffStat`, a
 *   clock) that is never cut, a `note` that may be (why it ran without
 *   asking), and, when it has children, the chevron that opens them under the
 *   words. `error` is why it failed, on a second line under the words.
 *   `live` is the call in flight: a spinner for its glyph, its words
 *   breathing. `action` is a control at the end of the line (Open session),
 *   outside the fold's trigger, so using it never opens the step.
 * - `TraceEvent`: what woke the agent or was decided while it waited (you
 *   approved a call, a session finished, another bot wrote), as a line of the
 *   same trace: its glyph takes the `tone`, its words never do, `detail` (why,
 *   in mono, red with `danger`) goes under them, and `children` (what the other bot said) fold under them.
 * - `TraceCommand`: a command in a step's `target`, mono in full ink, whole
 *   in its tooltip; `quiet` when the title says what it is for.
 * - `TraceOutput`: what a step returned, mono 12px starting under the words,
 *   wrapped, with no box and no line numbers.
 * - `TraceNote`: a step's words (the thinking, a plan), muted at 14px.
 * - `TraceLive`: the agent between calls, after the last step: a glyph that
 *   moves, "Thinking" or "Writing" breathing, the elapsed time in mono.
 */
function Trace({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="trace" role="list" className={cn('flex flex-col', className)} {...props} />;
}

/**
 * The trace's line: 28px at 13px, subtle, its words aligned with the column
 * (`-ml-2` takes back the hover pad). A step and a group's summary are both
 * this line.
 */
const TRACE_LINE =
  'min-w-0 -ml-2 inline-flex min-h-7 max-w-full items-center gap-2 self-start rounded-sm px-2 text-sm text-fg-subtle';

/** The line as a fold's trigger. */
const TRACE_TRIGGER = cn(TRACE_LINE, 'transition-colors duration-instant hover:text-fg-muted');

/**
 * Where a group's steps hang: a hairline under the summary's glyph (6px in),
 * the steps' glyphs 15px past it, under the summary's first letter (22px).
 */
const GROUP_RAIL = 'ml-1.5 flex flex-col border-l border-border-subtle pl-3.75';

/** Where a line's words start (the 14px glyph and the gap after it), for what stands under them. */
const UNDER_WORDS = 'pl-5.5';

/** Whether a step hangs on a group's rail, where the group's line already announces the work. */
const OnRail = React.createContext(false);

/** A note of more characters than fit in 96px keeps that much; a shorter one is always whole. */
const NOTE_FLOOR_CHARS = 13;

/** What a line says of its call, whether a step's or a group's. */
type TraceFacts = {
  /** The line's glyph, drawn at 14px. */
  icon: React.ReactNode;
  /** Still at work: a spinner in the glyph's place, the words breathing. */
  live?: boolean;
  /** "failed", "1 failed": in red after the words. */
  failed?: React.ReactNode;
  /** "14 results", a `DiffStat`, a clock: short, in mono, always whole. */
  meta?: React.ReactNode;
  /** A sentence or a name after the words, in mono, cut before the line is ("Always allowed for acme/docs"). */
  note?: string;
};

/**
 * A line's glyph, its words and its mono facts, on one baseline: mono a pixel
 * under the words reads as tall as them. The `meta` keeps its width beside a
 * long command. The `note` stops at 320px, its whole text the tooltip, and in
 * a narrower column shrinks well ahead of the words, down to 96px, so it never
 * pushes the line past its column or the words out of it. The cap is a length, not a share
 * of the line: the line is as wide as its content, so a share would cut a
 * note that fits. A live line's words are a `status`, the clock outside it, so
 * a screen reader hears what started and not every second, and hears a group
 * once rather than each step on its rail.
 */
function TraceLine({ icon, live = false, failed, meta, note, children }: TraceFacts & { children: React.ReactNode }) {
  const announced = !React.use(OnRail);
  return (
    <>
      <span aria-hidden className="flex shrink-0 [&_svg]:size-3.5">
        {live ? <LoaderIcon className="motion-safe:animate-spin" /> : icon}
      </span>
      <span className="flex min-w-0 items-baseline gap-2">
        <span role={live && announced ? 'status' : undefined} className={cn('min-w-0 truncate', live && 'motion-safe:animate-shimmer')}>
          {children}
        </span>
        {failed ? <span className="shrink-0 font-mono text-xs text-danger">{failed}</span> : null}
        {note ? (
          <span title={note} className={cn('max-w-80 truncate font-mono text-xs', note.length > NOTE_FLOOR_CHARS ? 'min-w-24 shrink-9' : 'shrink-0')}>
            {note}
          </span>
        ) : null}
        {meta ? <span className="figures shrink-0 whitespace-nowrap font-mono text-xs">{meta}</span> : null}
      </span>
    </>
  );
}

function TraceGroup({
  summary,
  detail,
  defaultOpen = false,
  className,
  children,
  ...facts
}: TraceFacts & {
  /** "Used 5 tools", "Searched the web 3 times". */
  summary: React.ReactNode;
  /** What the steps acted on, after the summary ("Read session · Listed hosts"). */
  detail?: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
  /** The `TraceStep`s, or a `TraceGroup` in a list item for a step that is a group itself (a call's subagents). */
  children: React.ReactNode;
}) {
  return (
    <Fold data-slot="trace-group" defaultOpen={defaultOpen} className={cn('flex flex-col', className)}>
      <FoldTrigger className={TRACE_TRIGGER}>
        <TraceLine {...facts}>
          {summary}
          {detail ? <span> {detail}</span> : null}
        </TraceLine>
      </FoldTrigger>
      <FoldPanel role="list" className={GROUP_RAIL}>
        <OnRail value={true}>{children}</OnRail>
      </FoldPanel>
    </Fold>
  );
}

function TraceStep({
  title,
  target,
  error,
  defaultOpen = false,
  action,
  className,
  children,
  ...facts
}: TraceFacts & {
  /** The verb: "Ran", "Searched the web for “bun”", "Get pull request". */
  title: React.ReactNode;
  /** What the step was pointed at, after the verb in muted ink: "notes.md", a `TraceCommand`. */
  target?: React.ReactNode;
  /** Why it failed, its first line, readable without opening the step; whole in its tooltip. */
  error?: string | null;
  defaultOpen?: boolean;
  /** A small control after the line (a ghost `xs` Button); never inside the trigger. */
  action?: React.ReactNode;
  className?: string;
  /** What it returned (`TraceOutput`, `TraceNote`); present, the line opens to it. */
  children?: React.ReactNode;
}) {
  const line = (
    <TraceLine {...facts}>
      {title}
      {target ? <span className="text-fg-muted"> {target}</span> : null}
    </TraceLine>
  );
  const head = children ? (
    <FoldTrigger className={TRACE_TRIGGER}>{line}</FoldTrigger>
  ) : (
    <div className={TRACE_LINE}>{line}</div>
  );
  const parts = (
    <>
      {action ? (
        <div className="flex max-w-full items-center gap-1">
          {head}
          <span className="flex shrink-0">{action}</span>
        </div>
      ) : (
        head
      )}
      {error ? (
        <p title={error} className={cn('m-0 mb-1 truncate font-mono text-xs text-danger', UNDER_WORDS)}>
          {error}
        </p>
      ) : null}
    </>
  );
  const box = {
    'data-slot': 'trace-step',
    'data-failed': facts.failed ? true : undefined,
    'data-live': facts.live || undefined,
    role: 'listitem',
    className: cn('flex flex-col', className),
  };
  if (!children) return <div {...box}>{parts}</div>;
  return (
    <Fold {...box} defaultOpen={defaultOpen}>
      {parts}
      <FoldPanel className={UNDER_WORDS}>{children}</FoldPanel>
    </Fold>
  );
}

const EVENT_GLYPH = { default: '', warning: 'text-warning', danger: 'text-danger' } as const;

/**
 * The words wrap to three lines, where a step's are cut at one, the whole of
 * them the tooltip, and why is never cut. So the glyph and the action stand on
 * the first line's 20px, inside the trace's 28.
 */
function TraceEvent({
  icon,
  tone = 'default',
  title,
  tooltip,
  detail,
  action,
  defaultOpen = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'title'> & {
  icon: React.ReactNode;
  tone?: keyof typeof EVENT_GLYPH;
  /** What happened, a sentence; a name in a `strong` takes muted ink. */
  title: React.ReactNode;
  /** What the words leave out (a job's command, a loop's prompt); the words themselves when left out. */
  tooltip?: string;
  /** Why, under the words; red with the `danger` tone. */
  detail?: string | null;
  /** A small control after the words (a ghost `xs` Button); never inside the trigger. */
  action?: React.ReactNode;
  defaultOpen?: boolean;
  /** What was said, in a `TraceNote`; present, the line opens to it. */
  children?: React.ReactNode;
}) {
  const whole = tooltip ?? (typeof title === 'string' ? title : undefined);
  const words = (
    <>
      <span aria-hidden className={cn('flex h-5 shrink-0 items-center [&_svg]:size-3.5', EVENT_GLYPH[tone])}>
        {icon}
      </span>
      <span title={whole} className="line-clamp-3 min-w-0 text-left leading-5 break-words [&_strong]:font-medium [&_strong]:text-fg-muted">
        {title}
      </span>
    </>
  );
  const line = 'items-start py-1';
  const parts = (
    <>
      <div className="flex max-w-full items-start gap-1">
        {children ? (
          <FoldTrigger className={cn(TRACE_TRIGGER, line, '[&>svg]:mt-1')}>{words}</FoldTrigger>
        ) : (
          <div className={cn(TRACE_LINE, line)}>{words}</div>
        )}
        {action ? <span className="flex h-7 shrink-0 items-center">{action}</span> : null}
      </div>
      {detail ? (
        <p
          className={cn(
            'm-0 mb-1 font-mono text-xs break-words',
            tone === 'danger' ? 'text-danger' : 'text-fg-subtle',
            UNDER_WORDS,
          )}
        >
          {detail}
        </p>
      ) : null}
    </>
  );
  const box = {
    'data-slot': 'trace-event',
    'data-tone': tone,
    className: cn('flex flex-col', className),
    ...props,
  };
  if (!children) return <div {...box}>{parts}</div>;
  return (
    <Fold {...box} defaultOpen={defaultOpen}>
      {parts}
      <FoldPanel className={UNDER_WORDS}>{children}</FoldPanel>
    </Fold>
  );
}

function TraceCommand({
  quiet = false,
  children,
}: {
  /** The words before it already say what the command is for, so it is there to check. */
  quiet?: boolean;
  children: string;
}) {
  return (
    <span title={children} className={cn('font-mono text-xs', quiet ? 'text-fg-subtle' : 'text-fg')}>
      {children}
    </span>
  );
}

function TraceOutput({ className, ...props }: React.ComponentProps<'pre'>) {
  return (
    <pre
      data-slot="trace-output"
      className={cn(
        'm-0 mt-1 mb-3 font-mono text-xs leading-[1.55] break-words whitespace-pre-wrap text-term-fg',
        className,
      )}
      {...props}
    />
  );
}

function TraceNote({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="trace-note"
      className={cn('mb-2 text-[14px] leading-[1.6] whitespace-pre-wrap text-pretty text-fg-muted', className)}
      {...props}
    />
  );
}

function TraceLive({
  glyph,
  elapsed,
  className,
  children,
}: {
  /** What moves beside the words (a thinking orb); the agent glyph when none is given. */
  glyph?: React.ReactNode;
  /** "12s", "00:12", in mono. */
  elapsed?: React.ReactNode;
  className?: string;
  /** What the agent is doing now: "Thinking", "Writing". */
  children: React.ReactNode;
}) {
  return (
    <div
      data-slot="trace-live"
      role="status"
      className={cn('flex min-h-8.5 items-center gap-2.5 text-[15px] tracking-[-0.011em] text-fg-muted', className)}
    >
      {glyph ?? (
        <span
          aria-hidden
          className="flex size-4 shrink-0 items-center justify-center font-mono text-lg leading-none text-chat-spinner before:content-['✻'] motion-safe:before:animate-agent-glyph"
        />
      )}
      <span className="flex min-w-0 items-baseline gap-2.5">
        <span className="min-w-0 truncate motion-safe:animate-shimmer">{children}</span>
        {elapsed ? <span className="figures shrink-0 font-mono text-[14px] text-fg-subtle">{elapsed}</span> : null}
      </span>
    </div>
  );
}

export { Trace, TraceCommand, TraceEvent, TraceGroup, TraceLive, TraceNote, TraceOutput, TraceStep };
