'use client';

import * as React from 'react';

import { clipOutput } from '../internal/clip-output';
import { cn } from '../lib/utils';

/**
 * The parts around an agent's calls that a trace (`chat-trace.tsx`, the line
 * each call is) does not draw, in muted ink so none reads as the answer.
 *
 * - `ToolCallOutput`: a call's text output, compact: its first five lines,
 *   a line too long to read cut to its head and tail, and "+N lines" under
 *   it, which shows the whole output as it came. `maxLines={0}` keeps it all
 *   behind the control, for a call whose answer is drawn above it.
 * - `ToolCallTail`: under a command in flight, the last lines it printed,
 *   quiet mono in subtle ink on a group's rail, in a window three lines tall
 *   from its first line, so it never grows a line at a time; each line cut
 *   to the column.
 * - `AgentActivity`: rising into place, what the agent says it is doing now, at the
 *   foot of a working turn, as its own terminal draws it: the glyph turning
 *   in Claude's clay, its word ("Mustering…") with a glint sweeping it, and
 *   the counts it keeps beside it in mono ("4m 31s · ↓ 15.9k tokens").
 */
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
  /** Lines drawn before the "+N lines" control; 0 draws only the control. */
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
      {text ? <span>{text}</span> : null}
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

/** The lines a `ToolCallTail` shows: what the eye takes in while a command runs. */
const TOOL_CALL_TAIL_LINES = 3;

function ToolCallTail({ lines, className }: { lines: readonly string[]; className?: string }) {
  return (
    <div
      data-slot="tool-call-tail"
      className={cn(
        'ml-1.5 flex h-[4.8em] flex-col overflow-hidden border-l border-border-subtle pl-3.75 font-mono text-[11.5px] leading-[1.6] text-fg-subtle motion-safe:animate-appear',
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

export { AgentActivity, ToolCallOutput, ToolCallTail };
export type { ToolCallOutputLabels };
