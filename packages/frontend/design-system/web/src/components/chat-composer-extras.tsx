'use client';

import { ArrowUpIcon, LoaderIcon, MicIcon, XIcon } from 'lucide-react';
import type * as React from 'react';

import { cn } from '../lib/utils';
import { IconButton } from './icon-button';

/**
 * The chat composer's extras (Chat Components, Composer; Bots' foot row).
 *
 * - `VoiceRecorderBar`: while dictating, the composer's foot gives way to
 *   the recorder: a waveform growing in from the right over a dashed
 *   midline, the elapsed time in mono, cancel and the blue arrow up that
 *   stops it. Before the microphone answers it says so; after,
 *   "Transcribing…", in the same row.
 * - `DictationButton`: the mic, a 30px square, on the danger surface while
 *   it records. Every field that takes dictation shows this one.
 * - `DictationFrame`: a plain multi-line field that takes dictation: the
 *   field with the mic in its bottom-right corner (the field keeps room for
 *   it on the right), and the recorder under it while dictating.
 * - `ComposerContextMeter`: how full the model's context is, a 16px pie in
 *   a 28px round button (an outlined circle, the used share a wedge inside
 *   it, so it never reads as a spinner) in blue (amber from 80%), the
 *   share itself in its name and title; a click compacts the thread.
 * - `ComposerMenu`: what opens above the composer while typing `/` or `@`,
 *   or from the + button: groups under 11px eyebrows, 32px rows of a glyph,
 *   the name, a line and a trailing mono hint (the command, a shortcut).
 */
function VoiceRecorderBar({
  state = 'recording',
  levels = [],
  elapsed,
  onCancel,
  onStop,
  labels,
  className,
}: {
  state?: 'waiting' | 'recording' | 'transcribing';
  /** The last levels, 0–1, oldest first; drawn from the right. */
  levels?: readonly number[];
  /** "0:07". */
  elapsed?: React.ReactNode;
  onCancel?: () => void;
  onStop?: () => void;
  labels?: { waiting?: string; transcribing?: string; cancel?: string; stop?: string };
  className?: string;
}) {
  if (state !== 'recording') {
    return (
      <div
        data-slot="voice-recorder-bar"
        data-state={state}
        role="status"
        className={cn('flex items-center gap-2.5 rounded-lg border border-border-subtle bg-card py-2 pr-2 pl-3.5 text-[13px] text-fg-muted', className)}
      >
        {/* The recording's row, its midline still drawn, so the bar does not
            change shape between waiting, listening and transcribing. */}
        <span className="flex h-7 shrink-0 items-center gap-2">
          <LoaderIcon aria-hidden className="size-3.5 motion-safe:animate-spin" />
          {state === 'waiting'
            ? (labels?.waiting ?? 'Waiting for microphone…')
            : (labels?.transcribing ?? 'Transcribing…')}
        </span>
        <span aria-hidden className="h-0 min-w-0 flex-1 border-t border-dashed border-border" />
      </div>
    );
  }
  return (
    <div
      data-slot="voice-recorder-bar"
      data-state="recording"
      className={cn('flex items-center gap-2.5 rounded-lg border border-border-subtle bg-card py-2 pr-2 pl-3.5', className)}
    >
      <div aria-hidden className="relative flex h-7 min-w-0 flex-1 items-center overflow-hidden">
        <span className="absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
        <div className="relative ml-auto flex h-full items-center gap-0.5">
          {levels.map((level, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a level's place is its time.
              key={i}
              className="w-0.5 rounded-[1px] bg-fg"
              // biome-ignore lint/style/noInlineStyles: the bar's height is the level.
              style={{ height: `${Math.max(8, Math.round(level * 100))}%` }}
            />
          ))}
        </div>
      </div>
      {elapsed ? <span className="figures font-mono text-[12.5px] text-fg-muted">{elapsed}</span> : null}
      <IconButton
        aria-label={labels?.cancel ?? 'Cancel voice recording'}
        size="sm"
        onClick={onCancel}
        className="bg-hover-surface text-fg hover:bg-control-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-ring"
      >
        <XIcon />
      </IconButton>
      <IconButton
        aria-label={labels?.stop ?? 'Stop voice recording'}
        variant="primary"
        size="sm"
        onClick={onStop}
        className="focus-visible:ring-3 focus-visible:ring-ring"
      >
        <ArrowUpIcon aria-hidden strokeWidth={2.2} />
      </IconButton>
    </div>
  );
}

function DictationButton({
  recording = false,
  onClick,
  labels,
  className,
}: {
  recording?: boolean;
  onClick: () => void;
  labels?: { dictate?: string; stop?: string };
  className?: string;
}) {
  return (
    <IconButton
      data-slot="dictation-button"
      aria-label={recording ? (labels?.stop ?? 'Stop recording') : (labels?.dictate ?? 'Dictate')}
      aria-pressed={recording}
      size="sm"
      shape="square"
      onClick={onClick}
      className={cn(
        'size-[30px]',
        recording && 'bg-danger-surface text-danger hover:bg-danger-surface hover:text-danger',
        className,
      )}
    >
      <MicIcon className="size-[15px]" />
    </IconButton>
  );
}

/**
 * Dictation, as a field's host takes it: the mic, the recorder while it is
 * recording or transcribing, and what went wrong last. The kit fills it
 * (`dictationSlots`); every host — `DictationFrame`, `Composer`,
 * `ChatComposer`, `DiffCommentDraft`, `ReviewDecision` — places the three
 * and knows nothing else about dictation.
 */
interface DictationSlot {
  /** The `DictationButton`; absent, the host draws no mic. */
  mic?: React.ReactNode;
  /** While dictating, the `VoiceRecorderBar`. */
  recorder?: React.ReactNode;
  /** What went wrong last, said under the field. */
  notice?: React.ReactNode;
  /**
   * Ends the recording and settles once what was said is in the field: true
   * when it landed (or there was nothing to hear), false when it failed. A
   * composer's Enter while the recorder shows calls it, and sends nothing.
   */
  finish?: () => Promise<boolean>;
}

function DictationFrame({
  dictation,
  children,
  className,
}: {
  dictation?: DictationSlot;
  /** The field: a `Textarea`, or a component that draws one. */
  children: React.ReactNode;
  className?: string;
}) {
  const below = dictation?.recorder ?? dictation?.notice;
  return (
    <div data-slot="dictation-frame" className={cn('flex flex-col gap-2', className)}>
      {/* The mic stands clear of the field's resize grip, in the bottom-right corner. */}
      <div className={cn('relative', dictation?.mic && '[&_textarea]:pr-13')}>
        {children}
        {dictation?.mic ? <div className="absolute right-4 bottom-1.5">{dictation.mic}</div> : null}
      </div>
      {below}
    </div>
  );
}

const RING_R = 7;
/** The wedge is a circle stroked as wide as it is across, so its dash is a slice. */
const WEDGE_R = 2.5;
const WEDGE_C = 2 * Math.PI * WEDGE_R;
/** The share from which the ring takes the warning tone, as the usage popover's bars do. */
const RING_WARN_AT = 80;

function ComposerContextMeter({
  value,
  onCompact,
  label,
  className,
  ...props
}: Omit<React.ComponentProps<'button'>, 'value' | 'type' | 'children'> & {
  /** How full the context is, 0–100. */
  value: number;
  onCompact?: () => void;
  /** The title and accessible name ("23% of context used. Click to compact."). */
  label?: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const name = label ?? `${pct}% of context used${onCompact ? '. Click to compact.' : ''}`;
  return (
    <button
      type="button"
      data-slot="composer-context-meter"
      aria-label={name}
      title={name}
      disabled={!onCompact && !props.onClick}
      className={cn(
        'inline-flex size-7 shrink-0 items-center justify-center rounded-pill text-fg-subtle outline-none transition-colors duration-fast enabled:hover:bg-hover-surface focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
        className,
      )}
      {...props}
      onClick={(event) => {
        onCompact?.();
        props.onClick?.(event);
      }}
    >
      {/* A pie, not an arc: a lone arc over a faint track reads as a
          spinner, most of all beside a bot that is working. */}
      <svg aria-hidden viewBox="0 0 16 16" className="size-4 -rotate-90">
        <circle cx="8" cy="8" r={RING_R} fill="none" strokeWidth="1.5" className="stroke-border" />
        <circle
          cx="8"
          cy="8"
          r={WEDGE_R}
          fill="none"
          strokeWidth={WEDGE_R * 2}
          strokeDasharray={WEDGE_C}
          strokeDashoffset={WEDGE_C * (1 - pct / 100)}
          className={cn(
            'transition-[stroke-dashoffset] duration-slow ease-standard',
            pct >= RING_WARN_AT ? 'stroke-warning' : 'stroke-primary',
            pct === 0 && 'opacity-0',
          )}
        />
      </svg>
    </button>
  );
}

function ComposerMenu({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="composer-menu"
      role="listbox"
      className={cn('flex flex-col rounded-md border border-border-subtle bg-card p-1 shadow-popover', className)}
      {...props}
    />
  );
}

function ComposerMenuGroup({
  label,
  className,
  children,
}: {
  label?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a listbox's group is a role, not an element.
    <div role="group" data-slot="composer-menu-group" className={cn('flex flex-col', className)}>
      {label ? (
        <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium tracking-[0.02em] text-fg-subtle uppercase first:pt-1.5">
          {label}
        </div>
      ) : null}
      {children}
    </div>
  );
}

function ComposerMenuItem({
  icon,
  description,
  hint,
  mono = false,
  highlighted = false,
  disabled = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'role'> & {
  icon?: React.ReactNode;
  description?: React.ReactNode;
  /** Trailing, mono: the command ("/plan"), a shortcut, a check. */
  hint?: React.ReactNode;
  /** The name in mono: a file. */
  mono?: boolean;
  /** The keyboard's place in the list. */
  highlighted?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      role="option"
      aria-selected={highlighted}
      aria-disabled={disabled || undefined}
      data-slot="composer-menu-item"
      data-highlighted={highlighted || undefined}
      className={cn(
        'flex h-8 cursor-default items-center gap-2.5 rounded-sm px-2.5 text-[13.5px] text-fg hover:bg-hover-surface data-highlighted:bg-hover-surface aria-disabled:opacity-45',
        className,
      )}
      {...props}
    >
      {icon ? (
        <span aria-hidden className="flex shrink-0 text-fg-muted [&_svg]:size-3.5">
          {icon}
        </span>
      ) : null}
      <span className={cn('shrink-0', mono ? 'font-mono text-[12.5px]' : 'font-medium', !description && 'flex-1 truncate')}>
        {children}
      </span>
      {description ? <span className="min-w-0 flex-1 truncate text-[12.5px] text-fg-muted">{description}</span> : null}
      {hint ? <span className="flex shrink-0 font-mono text-[11.5px] text-fg-subtle [&_svg]:size-3.5">{hint}</span> : null}
    </div>
  );
}

export {
  ComposerContextMeter,
  ComposerMenu,
  ComposerMenuGroup,
  ComposerMenuItem,
  DictationButton,
  DictationFrame,
  VoiceRecorderBar,
};
export type { DictationSlot };
