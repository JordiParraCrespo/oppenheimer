'use client';

import * as React from 'react';

import { clipLine, linesOf } from '../internal/clip-output';
import { Fold, FoldPanel, FoldTrigger } from '../internal/fold';
import { cn } from '../lib/utils';

/**
 * A bot's chat draws its work as a trace (Bots, AI Elements), not as the
 * agent's tool-call groups in `chat-work`: a line per step at 13px in subtle
 * ink, under the reply's 15px so the work never competes with the answer,
 * that opens to what the step returned.
 *
 * - `Trace`: the steps of one run of work, a list.
 * - `TraceGroup`: several steps a bot ran together, folded into one quiet
 *   line with a step's 14px glyph ("Used 5 tools", "1 failed" in red after
 *   it); open, its `TraceStep`s hang from a hairline under that glyph, each
 *   as it reads alone, their glyphs under the summary's first letter. A
 *   run of read-only steps is "Explored" with what it read in `detail`
 *   ("Read session · Listed hosts"), subtle after the summary.
 * - `TraceStep`: one step, 28px: the 14px glyph, its title (truncated)
 *   with its `target` after it in muted ink, a mono meta ("14 results", "2
 *   failed"), and, when it has children, the chevron that opens them. `tone="danger"` sets the line in red (a
 *   failed command). Open, its children hang under the title. `action` is
 *   a control at the end of the line (Open session), outside the fold's
 *   trigger, so using it never opens the step.
 * - `TraceOutput`: what a step returned, on the card at the 10px radius:
 *   mono 12.5px lines, numbered, scrolling past 256px. `maxLines` cuts a
 *   long one with "+N lines" under it, and while it is cut a line too long
 *   to read keeps only its head and tail; `0` keeps it behind "Show raw
 *   output", for a step whose summary is drawn above it.
 * - `TraceNote`: a step's words (the thinking, a plan), muted at 14px.
 * - `TraceLive`: the run in flight, after the last step: a spinner, what it
 *   is doing now breathing ("Searching abortSignal", "Writing"), the
 *   elapsed time in mono.
 */
function Trace({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="trace" role="list" className={cn('flex flex-col', className)} {...props} />;
}

/**
 * The trace's line: 28px at 13px, subtle, its words aligned with the column
 * (`-ml-2` takes back the hover pad). A step and a group's summary are both
 * this line.
 */
const LINE_METRICS =
  '-ml-2 inline-flex min-h-7 max-w-full items-center self-start rounded-sm px-2 text-sm text-fg-subtle';

const TRACE_LINE = cn(LINE_METRICS, 'gap-2 data-[tone=danger]:text-danger');

/**
 * Where a group's steps hang: a hairline under the summary's glyph (6px in),
 * the steps' glyphs 15px past it, under the summary's first letter (22px).
 */
const GROUP_RAIL = 'ml-1.5 flex flex-col border-l border-border-subtle pl-3.75';

/** A line's glyph, at 14px: the width `GROUP_RAIL`'s indent is measured from. */
function TraceGlyph({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden className="flex shrink-0 [&_svg]:size-3.5">
      {children}
    </span>
  );
}

/**
 * A line's words and its mono meta ("1 failed", "14 results", the clock),
 * on one baseline: mono a pixel under the words reads as tall as them. A
 * meta that is a sentence (why a call ran without asking) stops at 320px,
 * its whole text the tooltip, and shrinks with the words in a narrower
 * column, so it never pushes the line past its column or the words out of
 * it. The cap is a length, not a share of the line: the line is as wide as
 * its content, so a share would cut a meta that fits.
 */
function TraceWords({
  meta,
  metaClassName,
  children,
}: {
  meta?: React.ReactNode;
  metaClassName?: string;
  children: React.ReactNode;
}) {
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="min-w-0 truncate">{children}</span>
      {meta ? (
        <span
          title={typeof meta === 'string' ? meta : undefined}
          className={cn('figures min-w-0 max-w-80 truncate font-mono text-xs', metaClassName)}
        >
          {meta}
        </span>
      ) : null}
    </span>
  );
}

function TraceGroup({
  icon,
  summary,
  detail,
  failed,
  defaultOpen = false,
  className,
  children,
}: {
  /** The group's glyph, drawn at 16px like a step's. */
  icon: React.ReactNode;
  /** "Used 5 tools", "Searched the web 3 times". */
  summary: React.ReactNode;
  /** What the steps acted on, after the summary ("Read session · Listed hosts"). */
  detail?: React.ReactNode;
  /** "1 failed", in red after the summary. */
  failed?: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
  /** The `TraceStep`s. */
  children: React.ReactNode;
}) {
  return (
    <Fold data-slot="trace-group" defaultOpen={defaultOpen} className={cn('flex flex-col', className)}>
      <FoldTrigger
        className={cn(LINE_METRICS, 'gap-2 transition-colors duration-instant hover:text-fg-muted [&>svg:last-child]:size-3.25')}
      >
        <TraceGlyph>{icon}</TraceGlyph>
        <TraceWords meta={failed} metaClassName="text-danger">
          {summary}
          {detail ? <span> {detail}</span> : null}
        </TraceWords>
      </FoldTrigger>
      <FoldPanel role="list" className={GROUP_RAIL}>
        {children}
      </FoldPanel>
    </Fold>
  );
}

function TraceStep({
  icon,
  title,
  target,
  meta,
  tone = 'default',
  defaultOpen = false,
  action,
  className,
  children,
}: {
  /** The step's glyph, drawn at 14px. */
  icon: React.ReactNode;
  /** The verb: "Searched", "Failed to run", "Get pull request". */
  title: React.ReactNode;
  /** What the step was pointed at, after the verb in muted ink: "abortSignal", "pnpm test". */
  target?: React.ReactNode;
  /** "14 results", "2 failed", a `DiffStat`; in mono. */
  meta?: React.ReactNode;
  /** `danger`: the step failed, its line in red. */
  tone?: 'default' | 'danger';
  defaultOpen?: boolean;
  /** A small control after the line (a ghost `xs` Button); never inside the trigger. */
  action?: React.ReactNode;
  className?: string;
  /** What it returned (`TraceOutput`, `TraceNote`); present, the line opens to it. */
  children?: React.ReactNode;
}) {
  const line = (
    <>
      <TraceGlyph>{icon}</TraceGlyph>
      <TraceWords
        meta={meta}
        metaClassName={tone === 'danger' ? 'text-danger' : 'text-fg-subtle'}
      >
        {title}
        {target ? <span className={tone === 'danger' ? undefined : 'text-fg-muted'}> {target}</span> : null}
      </TraceWords>
    </>
  );
  const withAction = (head: React.ReactNode) =>
    action ? (
      <div className="flex max-w-full items-center gap-1">
        {head}
        <span className="flex shrink-0">{action}</span>
      </div>
    ) : (
      head
    );
  if (!children) {
    return (
      <div data-slot="trace-step" role="listitem" data-tone={tone} className={cn('flex flex-col', className)}>
        {withAction(
          <div data-tone={tone} className={TRACE_LINE}>
            {line}
          </div>,
        )}
      </div>
    );
  }
  return (
    <Fold
      data-slot="trace-step"
      role="listitem"
      data-tone={tone}
      defaultOpen={defaultOpen}
      className={cn('flex flex-col', className)}
    >
      {withAction(
        <FoldTrigger
          data-tone={tone}
          className={cn(
            TRACE_LINE,
            'transition-colors duration-instant hover:text-fg-muted data-[tone=danger]:hover:text-danger [&>svg:last-child]:size-3.25',
          )}
        >
          {line}
        </FoldTrigger>,
      )}
      <FoldPanel className="pl-5.5">{children}</FoldPanel>
    </Fold>
  );
}

type TraceOutputLabels = {
  /** The button that shows output kept back entirely (`maxLines={0}`). */
  raw: string;
  /** The button under a cut: how many more lines it shows. */
  more: (count: number) => string;
  /** The button when every line is drawn but some were cut to their head and tail. */
  full: string;
  less: string;
};

const TRACE_OUTPUT_LABELS: TraceOutputLabels = {
  raw: 'Show raw output',
  more: (count) => `+${count} ${count === 1 ? 'line' : 'lines'}`,
  full: 'Show full lines',
  less: 'Show less',
};

function outputToggleLabel(label: TraceOutputLabels, expanded: boolean, lineCount: number, maxLines: number): string {
  if (expanded) return label.less;
  if (maxLines === 0) return label.raw;
  if (lineCount > maxLines) return label.more(lineCount - maxLines);
  return label.full;
}

function TraceOutput({
  maxLines,
  labels,
  className,
  children,
}: {
  /** Lines drawn before a "Show N more lines" button; 0 keeps the output behind "Show raw output". */
  maxLines?: number;
  labels?: Partial<TraceOutputLabels>;
  className?: string;
  children: string;
}) {
  const label = { ...TRACE_OUTPUT_LABELS, ...labels };
  const [expanded, setExpanded] = React.useState(false);
  const all = linesOf(children);
  const clipping = maxLines !== undefined && !expanded;
  const cut = clipping && all.length > maxLines;
  const lines = (cut ? all.slice(0, maxLines) : all).map((line) => (clipping ? clipLine(line) : line));
  const clipsLines = maxLines !== undefined && maxLines > 0 && all.slice(0, maxLines).some((line) => clipLine(line) !== line);
  const toggle =
    maxLines !== undefined && (all.length > maxLines || clipsLines) ? (
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="mb-2.5 self-start rounded-xs text-[13px] text-fg-muted outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-ring"
      >
        {outputToggleLabel(label, expanded, all.length, maxLines)}
      </button>
    ) : null;
  if (lines.length === 0) return toggle;
  return (
    <div className="flex flex-col">
      <div data-slot="trace-output" className={cn('mt-0.5 mb-2.5 overflow-hidden rounded-md bg-card', className)}>
        <div className="max-h-64 overflow-auto py-3 font-mono text-[12.5px] leading-[1.65]">
          {lines.map((text, index) => (
            // A step's output never reorders: a line's place is its identity.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <div key={index} className="flex min-w-max">
              <span aria-hidden className="figures w-10 shrink-0 pr-3.5 text-right text-fg-subtle select-none">
                {index + 1}
              </span>
              <span className="pr-4 whitespace-pre-wrap text-fg">{text}</span>
            </div>
          ))}
        </div>
      </div>
      {toggle}
    </div>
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
  /** What the run is doing now: "Thinking", "Searching abortSignal", "Writing". */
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

export { Trace, TraceGroup, TraceLive, TraceNote, TraceOutput, TraceStep };
export type { TraceOutputLabels };
