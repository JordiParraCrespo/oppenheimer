'use client';

import { LoaderIcon } from 'lucide-react';
import * as React from 'react';

import { clipOutput } from '../internal/clip-output';
import { Fold, FoldPanel, FoldTrigger } from '../internal/fold';
import { cn } from '../lib/utils';

/** Whether a row stands in an open group's card, where it wears its glyph and the card's inset. */
const InGroup = React.createContext(false);

/**
 * What the agent did in a turn (Chat Components, Work and tools), in muted
 * ink so it never reads as the answer. A line of its own is the answer's
 * 15px, on the answer's left edge with no glyph, so work and words are one
 * column; the rows inside an open group are 13.5px in a hairline card.
 *
 * - `ToolCallGroup`: a settled run of calls folded into one verb summary
 *   ("Read 3 files, searched 2 patterns, ran 2 commands, 1 failed", the
 *   failure in red via `failed`); open, its `ToolCallRow`s are ruled in a
 *   card. A run of read-only calls is the same fold with `summary`
 *   "Explored" ("Exploring" while it runs) and its targets in `detail`
 *   ("Read a.ts, b.ts · Searched foo"), subtle and cut to one line.
 * - `ToolCallRow`: one call, 28px: the glyph (in a group), the verb, the
 *   target in mono in full ink, then a mono meta (a line range, "14 results", "exit 1"
 *   in red with `tone="danger"`, a `DiffStat`). `output` makes the row a
 *   fold over the call's output on the terminal ground, its children (the
 *   images the call returned) under it or alone, and `error` is a
 *   failure's first line, in red under the verb.
 * - `ToolCallOutput`: a call's text output, compact: its first five lines,
 *   a line too long to read cut to its head and tail, and "+N lines" under
 *   it, which shows the whole output as it came.
 * - `ToolCallLive`: the call in flight, in place of the summary: a spinner,
 *   the verb and target breathing, the elapsed time, on a row's one line.
 * - `ToolCallTail`: under a command in flight, the last lines it printed,
 *   quiet mono in subtle ink behind a hairline, in a window three lines
 *   tall from its first line, so it never grows a line at a time; each
 *   line cut to the column.
 * - `AgentActivity`: rising into place, what the agent says it is doing now, at the
 *   foot of a working turn, as its own terminal draws it: the glyph turning
 *   in Claude's clay, its word ("Mustering…") with a glint sweeping it, and
 *   the counts it keeps beside it in mono ("4m 31s · ↓ 15.9k tokens").
 * - `ReasoningRow`: "Thought for 9s", folded; open, the thinking reads in
 *   the muted tone behind a hairline.
 *
 * A bot's chat draws its work as a trace instead: `chat-trace.tsx`.
 */
function ToolCallGroup({
  summary,
  detail,
  failed,
  defaultOpen = false,
  className,
  children,
}: {
  summary: React.ReactNode;
  /** What the run acted on, after the summary in subtle ink, cut to the line ("Read a.ts · Searched foo"). */
  detail?: React.ReactNode;
  /** "1 failed", in red after the summary. */
  failed?: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
  /** The `ToolCallRow`s. */
  children: React.ReactNode;
}) {
  return (
    <Fold
      data-slot="tool-call-group"
      defaultOpen={defaultOpen}
      className={cn('flex flex-col text-[15px] text-fg-muted', className)}
    >
      <FoldTrigger className="inline-flex max-w-full items-center gap-1.75 self-start">
        <span className="shrink-0">
          {summary}
          {failed ? (
            <>
              {', '}
              <span className="text-danger">{failed}</span>
            </>
          ) : null}
        </span>
        {detail ? <span className="min-w-0 truncate text-fg-subtle">{detail}</span> : null}
      </FoldTrigger>
      <FoldPanel className="mt-2 flex flex-col divide-y divide-border-subtle rounded-lg border border-border-subtle text-[13.5px] *:px-3 *:py-1">
        <InGroup value={true}>{children}</InGroup>
      </FoldPanel>
    </Fold>
  );
}

/**
 * What a call reads as, done or running, on one line: the verb and the meta
 * whole, the target cut to the room between them, so a long command never
 * widens the chat. `className` dresses the verb and target together.
 */
function ToolCallWords({
  verb,
  target,
  meta,
  className,
  metaClassName,
}: {
  verb: React.ReactNode;
  target?: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
  metaClassName?: string;
}) {
  return (
    <>
      <span className={cn('flex min-w-0 items-center gap-2.25', className)}>
        <span className="shrink-0">{verb}</span>
        {target ? <span className="min-w-0 truncate font-mono text-[0.88em] text-fg">{target}</span> : null}
      </span>
      {meta ? <span className={cn('figures flex shrink-0 gap-1.5 font-mono text-[11.5px]', metaClassName)}>{meta}</span> : null}
    </>
  );
}

function ToolCallRow({
  icon,
  verb,
  target,
  meta,
  tone = 'default',
  error,
  output,
  className,
  children,
}: {
  icon: React.ReactNode;
  verb: React.ReactNode;
  target?: React.ReactNode;
  meta?: React.ReactNode;
  /** `danger` sets the meta in red (a non-zero exit). */
  tone?: 'default' | 'danger';
  /** A failure's first line, readable without opening the row. */
  error?: React.ReactNode;
  /** The call's output; present, the row folds over it. */
  output?: React.ReactNode;
  className?: string;
  /** What else the call returned (`ChatImage`s), under its output; drawn only while the row is open. */
  children?: React.ReactNode;
}) {
  const grouped = React.use(InGroup);
  const line = (
    <>
      {grouped ? (
        <span aria-hidden className="flex text-fg-subtle [&_svg]:size-3.5">
          {icon}
        </span>
      ) : null}
      <ToolCallWords verb={verb} target={target} meta={meta} metaClassName={tone === 'danger' ? 'text-danger' : 'text-fg-subtle'} />
    </>
  );
  const box = cn('flex flex-col', !grouped && 'text-[15px] text-fg-muted', className);
  const failure = error ? (
    <p className={cn('m-0 truncate font-mono text-[12px] text-danger', grouped && 'pl-5.75')}>{error}</p>
  ) : null;
  if (!output && !children) {
    return (
      <div data-slot="tool-call-row" className={box}>
        <div className="flex min-h-7 items-center gap-2.25">{line}</div>
        {failure}
      </div>
    );
  }
  return (
    <Fold data-slot="tool-call-row" className={box}>
      <FoldTrigger className="flex min-h-7 items-center gap-2.25">{line}</FoldTrigger>
      {failure}
      <FoldPanel className={cn(grouped && 'pl-5.75')}>
        {output ? (
          <pre className="mt-1 mb-2 overflow-x-auto rounded-sm bg-term-bg px-3 py-2.5 font-mono text-[12px] leading-[1.55] text-term-fg">
            {output}
          </pre>
        ) : null}
        {children ? <div className="mt-1 mb-2 flex flex-wrap gap-1.5">{children}</div> : null}
      </FoldPanel>
    </Fold>
  );
}

type ToolCallOutputLabels = {
  /** The control under a cut: how many more lines the whole output has. */
  more: (count: number) => string;
  /** The same control when every line is drawn but some were cut short. */
  full: string;
  less: string;
};

const TOOL_CALL_OUTPUT_LABELS: ToolCallOutputLabels = {
  more: (count) => `+${count} ${count === 1 ? 'line' : 'lines'}`,
  full: 'Show full lines',
  less: 'Show less',
};

/** How many lines a call's output draws before "+N lines", as Codex's transcript caps a call. */
const TOOL_CALL_OUTPUT_LINES = 5;

function outputToggleLabel(label: ToolCallOutputLabels, expanded: boolean, hidden: number): string {
  if (expanded) return label.less;
  if (hidden > 0) return label.more(hidden);
  return label.full;
}

function ToolCallOutput({
  maxLines = TOOL_CALL_OUTPUT_LINES,
  labels,
  children,
}: {
  /** Lines drawn before the "+N lines" control. */
  maxLines?: number;
  labels?: Partial<ToolCallOutputLabels>;
  /** The whole output, as text; the compact view clips it, the open one draws all of it. */
  children: string;
}) {
  const label = { ...TOOL_CALL_OUTPUT_LABELS, ...labels };
  const [expanded, setExpanded] = React.useState(false);
  const clipped = clipOutput(children, maxLines);
  const clips = clipped.hidden > 0 || clipped.cut;
  const text = expanded || !clips ? children.replace(/\n$/, '') : clipped.lines.join('\n');
  return (
    <span data-slot="tool-call-output" className="flex flex-col">
      <span>{text}</span>
      {clips ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="mt-1.5 self-start rounded-xs font-sans text-[12px] text-term-dim outline-none hover:text-term-fg focus-visible:ring-2 focus-visible:ring-ring"
        >
          {outputToggleLabel(label, expanded, clipped.hidden)}
        </button>
      ) : null}
    </span>
  );
}

function ToolCallLive({
  verb,
  target,
  elapsed,
  className,
}: {
  verb: React.ReactNode;
  target?: React.ReactNode;
  elapsed?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="tool-call-live"
      role="status"
      className={cn('flex min-w-0 items-center gap-1.75 text-[15px] text-fg-muted', className)}
    >
      <span aria-hidden className="flex w-4 shrink-0 justify-center">
        <LoaderIcon className="size-3.5 motion-safe:animate-spin" />
      </span>
      <ToolCallWords
        verb={verb}
        target={target}
        meta={elapsed}
        className="gap-1 motion-safe:animate-shimmer"
        metaClassName="text-fg-subtle"
      />
    </div>
  );
}

/** The lines a `ToolCallTail` shows: what the eye takes in while a command runs. */
const TOOL_CALL_TAIL_LINES = 3;

function ToolCallTail({ lines, className }: { lines: readonly string[]; className?: string }) {
  return (
    <div
      data-slot="tool-call-tail"
      className={cn(
        'ml-1.75 flex h-[4.8em] flex-col overflow-hidden border-l border-border-subtle pl-3.5 font-mono text-[11.5px] leading-[1.6] text-fg-subtle motion-safe:animate-appear',
        className,
      )}
    >
      {lines.slice(-TOOL_CALL_TAIL_LINES).map((line, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a line's place in the window is all it is; the text under it moves up
        <span key={index} className="truncate whitespace-pre">
          {line}
        </span>
      ))}
    </div>
  );
}

function AgentActivity({
  verb,
  detail,
  className,
}: {
  /** The agent's word, without its ellipsis ("Mustering", "Running the tests"). */
  verb: React.ReactNode;
  /** "4m 31s · ↓ 15.9k tokens"; it moves every second, so it is not announced. */
  detail?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="agent-activity"
      role="status"
      className={cn('flex min-w-0 items-center gap-2 py-1 text-[14px] motion-safe:animate-appear', className)}
    >
      <span
        aria-hidden
        className="flex w-4 shrink-0 justify-center font-mono text-[15px] leading-none text-chat-spinner before:content-['✻'] motion-safe:before:animate-agent-glyph"
      />
      <span className="shrink-0 font-medium text-chat-verb motion-safe:animate-verb-shimmer">{verb}…</span>
      {detail ? (
        <span aria-hidden className="figures min-w-0 truncate font-mono text-[12px] text-fg-subtle">
          ({detail})
        </span>
      ) : null}
    </div>
  );
}

function ReasoningRow({
  label,
  defaultOpen = false,
  className,
  children,
}: {
  /** "Thought for 9s". */
  label: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
  /** The thinking, as text. */
  children: React.ReactNode;
}) {
  return (
    <Fold
      data-slot="reasoning-row"
      defaultOpen={defaultOpen}
      className={cn('flex flex-col gap-2 text-[15px] text-fg-muted', className)}
    >
      <FoldTrigger className="inline-flex items-center gap-1.75 self-start">
        {label}
      </FoldTrigger>
      <FoldPanel render={<p />} className="m-0 border-l border-border-subtle pl-3 text-[14px] leading-[1.55] text-pretty">
        {children}
      </FoldPanel>
    </Fold>
  );
}

export { AgentActivity, ReasoningRow, ToolCallGroup, ToolCallLive, ToolCallOutput, ToolCallRow, ToolCallTail };
export type { ToolCallOutputLabels };
