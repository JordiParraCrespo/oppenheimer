'use client';

import { ArrowUpIcon, ChevronDownIcon, PaperclipIcon, PlusIcon, SquareIcon, XIcon } from 'lucide-react';
import type * as React from 'react';

import {
  ComposerFoot,
  ComposerFrame,
  ComposerRecorder,
  ComposerSendButton,
  ONE_LINE_FIELD,
  useComposerSend,
} from '../internal/composer-send';
import { cn } from '../lib/utils';
import type { DictationSlot } from './chat-composer-extras';
import { IconButton } from './icon-button';
import { ICON_ON_CAPS } from '../internal/icon-on-caps';

type ComposerAttachment = { id: string; name: string };

/**
 * What the composer's icon buttons say to a screen reader. English by default
 * for the showcase; a product passes its own, translated, since a label nobody
 * can override ships in one language to everyone.
 */
type ComposerLabels = {
  send: string;
  stop: string;
  attach: string;
  /** The remove button on one attachment chip. */
  removeAttachment: (name: string) => string;
};

const DEFAULT_COMPOSER_LABELS: ComposerLabels = {
  send: 'Send',
  stop: 'Stop',
  attach: 'Attach a file',
  removeAttachment: (name) => `Remove ${name}`,
};

/**
 * What `Composer` and `ComposerPill` draw alike, kept in one place so a rule
 * changed for one is changed for both: the files held for the message, the
 * send button's glyph (the arrow, or stop while busy), and the dictation
 * notice under the box. The send rules themselves are
 * `internal/composer-send`'s. Each composer keeps its own frame, because
 * the frame is what differs.
 */
function ComposerFileList({
  attachments,
  removeLabel,
  onRemove,
  className,
}: {
  attachments?: ComposerAttachment[];
  removeLabel: (name: string) => string;
  onRemove?: (id: string) => void;
  className?: string;
}) {
  if (!attachments || attachments.length === 0) return null;
  return (
    <div data-slot="composer-attachments" className={cn('flex flex-wrap gap-1.5', className)}>
      {attachments.map((file) => (
        <ComposerFile
          key={file.id}
          name={file.name}
          removeLabel={removeLabel(file.name)}
          onRemove={() => onRemove?.(file.id)}
        />
      ))}
    </div>
  );
}

function ComposerSendGlyph({ busy }: { busy: boolean }) {
  return busy ? (
    <SquareIcon className="size-3.5 fill-current" />
  ) : (
    <ArrowUpIcon className="size-[15px]" strokeWidth={2.2} />
  );
}

function ComposerNoticeFrame({ notice, children }: { notice?: React.ReactNode; children: React.ReactNode }) {
  if (!notice) return children;
  return (
    <div data-slot="composer-dictation" className="flex flex-col gap-2">
      {children}
      <div className="mx-4.5">{notice}</div>
    </div>
  );
}

/** What both composers take to write and send a draft. */
type ComposerSendProps = Omit<React.ComponentProps<'div'>, 'onSubmit'> & {
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onStop?: () => void;
  busy?: boolean;
  disabled?: boolean;
  /** Why the draft cannot be sent yet, though it can be written. Present: send is off and says this. */
  sendBlockedReason?: string;
  placeholder?: string;
  attachments?: ComposerAttachment[];
  onRemoveAttachment?: (id: string) => void;
};

/**
 * Composer — the prompt box: a 12px-radius field holding a growing textarea,
 * then a foot row with the tools. Focus takes the blue border and ring. Enter
 * submits, Shift+Enter inserts a newline; while `busy` the send button becomes
 * a stop button in the same corner.
 *
 * The foot row reads scope of action, then engine: attach and `tools` (the
 * permission level) on the left; a spacer; `engine` (agent, model, effort) on
 * the right; then mic and the round primary send. Both slots take
 * `ComposerToolButton`s. `dictation` (`DictationSlot`) puts the mic before
 * send; while dictating its recorder takes the foot row's place, and its
 * notice sits under the box. Attachments list under the textarea as removable
 * chips; they are never silently dropped.
 *
 * `sendBlockedReason` keeps the box usable but the send off, and says why
 * ("fable is offline — pick another host"): the draft is fine, the scope
 * above it is not. The button stays focusable (`aria-disabled`, not
 * `disabled`) with the reason as its description, so a keyboard or screen
 * reader user hears it, and as its title for the pointer.
 *
 * `scope` is New session's tabbed form: the scope chips (`ChipSelectTrigger`,
 * `tab` variant) sit in a grey band fused to the top of the field (control
 * fill, 12px top radii, inset 18px each side). With a band the field is the
 * taller one, 128px at 15px, because the sentence above has already said where
 * the work happens.
 *
 * `above` fuses something the run is waiting on to the field's top edge (a
 * `ComposerApproval`): it brings its own top radius and hairline, and the
 * field squares its top to meet it, so the two read as one box.
 *
 * A bot's composer is `ChatComposer`, which shares the send rules and the
 * send button with this one.
 */
function Composer({
  value,
  onValueChange,
  onSubmit,
  onStop,
  busy = false,
  disabled = false,
  sendBlockedReason,
  allowEmpty = false,
  placeholder = 'Describe a task or ask a question',
  attachments,
  onRemoveAttachment,
  onAttach,
  emoji,
  dictation,
  tools,
  engine,
  scope,
  above,
  minRows = 3,
  labels,
  className,
  ...props
}: ComposerSendProps & {
  /**
   * Send with nothing written: what is sent needs no text (a blank terminal).
   * Holds only while no file is attached: a file rides a written task, so the
   * text is required again as soon as one is.
   */
  allowEmpty?: boolean;
  /** Present: shows the attach button. */
  onAttach?: () => void;
  /** An emoji button, after the attach button. */
  emoji?: React.ReactNode;
  /** Dictation: the mic before send, the recorder in the foot row's place, the notice under the box. */
  dictation?: DictationSlot;
  /** Controls after attach: what the run may touch (the permission level). */
  tools?: React.ReactNode;
  /** Controls before the mic: who drives it and how hard it thinks (agent, model, effort). */
  engine?: React.ReactNode;
  /** The scope chips, in the band fused to the top of the field (`ChipSelectTrigger variant="tab"`). */
  scope?: React.ReactNode;
  /** What the run waits on, fused to the field's top edge (`ComposerApproval`). */
  above?: React.ReactNode;
  minRows?: number;
  /** The icon buttons' accessible names; any left out stay in English. */
  labels?: Partial<ComposerLabels>;
}) {
  const label = { ...DEFAULT_COMPOSER_LABELS, ...labels };
  const { blocked, canSend, submit, onKeyDown, fieldRef } = useComposerSend({
    value,
    busy,
    disabled,
    sendBlockedReason,
    allowEmpty,
    attachmentCount: attachments?.length,
    onSubmit,
    onStop,
    // While a recording is open, Enter ends it and sends nothing.
    settle: dictation?.recorder ? dictation.finish : undefined,
  });

  const box = (
    <ComposerFrame
      above={above}
      band={
        scope ? (
          <div
            data-slot="composer-scope"
            className="mx-[18px] flex flex-wrap items-center gap-0.5 self-stretch rounded-t-lg bg-control px-2 py-1"
          >
            {scope}
          </div>
        ) : undefined
      }
    >
      <div
        data-slot="composer"
        data-disabled={disabled || undefined}
        data-tabbed={scope ? '' : undefined}
        data-above={above ? '' : undefined}
        className={cn(
          'flex flex-col rounded-lg border border-field-border bg-field transition-[border-color,box-shadow] duration-fast ease-standard has-focus-visible:border-primary has-focus-visible:ring-3 has-focus-visible:ring-ring data-above:rounded-t-none data-above:border-t-border-subtle data-disabled:opacity-50',
          className,
        )}
        {...props}
      >
        <textarea
          ref={fieldRef}
          data-slot="composer-input"
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          rows={minRows}
          // `min-h`, not `rows`: `field-sizing-content` overrides `rows`, so an
          // empty composer would collapse to one line. The floor is the export's
          // 112px (`.op-composer__input`); `rows` stays for the no-`field-sizing`
          // fallback.
          className={cn(
            'field-sizing-content max-h-[40svh] w-full resize-none bg-transparent px-[18px] py-4 text-fg outline-none placeholder:text-field-placeholder',
            scope ? 'min-h-32 text-[15px] leading-normal' : 'min-h-28 text-compose',
          )}
        />
        <ComposerFileList
          attachments={attachments}
          removeLabel={label.removeAttachment}
          onRemove={onRemoveAttachment}
          className="px-3 pb-2.5"
        />
        {dictation?.recorder ? (
          // The bar is 16px taller than the foot row it replaces; it takes
          // that from the field's bottom padding, so the box keeps its height.
          <ComposerRecorder
            data-slot="composer-recorder"
            className="-mt-4 px-2.5 pb-2.5"
            onEnter={submit}
          >
            {dictation.recorder}
          </ComposerRecorder>
        ) : (
        <ComposerFoot
          data-slot="composer-foot"
          className="gap-1.5 px-2.5 pb-2.5"
          leading={
            <>
              {onAttach ? (
                <IconButton
                  aria-label={label.attach}
                  size="sm"
                  shape="square"
                  onClick={onAttach}
                  className="size-[30px]"
                >
                  <PaperclipIcon className="size-[15px]" />
                </IconButton>
              ) : null}
              {emoji}
              {tools}
            </>
          }
          engine={engine}
        >
          {dictation?.mic}
          <ComposerSendButton
            busy={busy}
            blocked={blocked}
            canSend={canSend}
            sendBlockedReason={sendBlockedReason}
            labels={label}
            onClick={submit}
            className="size-8"
          >
            <ComposerSendGlyph busy={busy} />
          </ComposerSendButton>
        </ComposerFoot>
        )}
      </div>
    </ComposerFrame>
  );
  return <ComposerNoticeFrame notice={dictation?.notice}>{box}</ComposerNoticeFrame>;
}

/**
 * ComposerPill — New session's prompt: one 16px-radius box holding a line that
 * grows, with Add files (+) at its start and the mic and the round send at its
 * end, so the box reads as a sentence to finish rather than a form to fill. It
 * stands as tall as a session chat's `ChatComposer` (`inline`), 46px for one
 * line, so the box New session starts in is the box the session goes on in.
 * What the run will use is not inside it: the caller lays those choices on a
 * `ComposerChoices` row under the box.
 *
 * It shares `Composer`'s send rules and its send button
 * (`internal/composer-send`): Enter sends, Shift+Enter breaks a line, a
 * `sendBlockedReason` keeps send focusable and says why it is off, and while
 * `busy` send becomes stop. Files list above the line as removable chips;
 * a recording takes a row under it, standing in for the mic and send until
 * it ends (Enter ends it and sends once the text lands), and its notice
 * sits under the box.
 */
function ComposerPill({
  value,
  onValueChange,
  onSubmit,
  onStop,
  busy = false,
  disabled = false,
  sendBlockedReason,
  allowEmpty = false,
  placeholder = 'Describe a task or ask a question',
  attachments,
  onRemoveAttachment,
  onAttach,
  emoji,
  dictation,
  labels,
  className,
  ...props
}: ComposerSendProps & {
  /** Send with nothing written, while no file rides along (a blank terminal). */
  allowEmpty?: boolean;
  /** Present: shows Add files at the line's start. */
  onAttach?: () => void;
  /** An emoji button, after Add files at the line's start. */
  emoji?: React.ReactNode;
  /** Dictation: the mic before send, the recorder as the box in the line's place, the notice under the box. */
  dictation?: DictationSlot;
  /** The icon buttons' accessible names; any left out stay in English. */
  labels?: Partial<ComposerLabels>;
}) {
  const label = { ...DEFAULT_COMPOSER_LABELS, ...labels };
  const { blocked, canSend, submit, onKeyDown, fieldRef } = useComposerSend({
    value,
    busy,
    disabled,
    sendBlockedReason,
    allowEmpty,
    attachmentCount: attachments?.length,
    onSubmit,
    onStop,
    // While a recording is open, Enter ends it and sends nothing.
    settle: dictation?.recorder ? dictation.finish : undefined,
  });

  const box = (
    <div
      data-slot="composer-pill"
      data-disabled={disabled || undefined}
      className={cn(
        'flex flex-col rounded-xl border border-field-border bg-field transition-[border-color,box-shadow] duration-fast ease-standard has-focus-visible:border-primary has-focus-visible:ring-3 has-focus-visible:ring-ring data-disabled:opacity-50',
        // The recorder bar is the box while it listens: one edge, not two.
        dictation?.recorder && 'border-transparent bg-transparent',
        className,
      )}
      {...props}
    >
      <ComposerFileList
        attachments={attachments}
        removeLabel={label.removeAttachment}
        onRemove={onRemoveAttachment}
        className="px-3 pt-3"
      />
      {/* While a recording is open the bar is the box, as in a session's
          chat: it takes the line's place and its edge. Enter, in the field
          or on the bar, ends the recording; the next one sends what was said. */}
      {dictation?.recorder ? (
        <ComposerRecorder data-slot="composer-recorder" className="w-full" onEnter={submit}>
          {dictation.recorder}
        </ComposerRecorder>
      ) : (
        <div className="flex items-end">
          {onAttach || emoji ? (
            <span className="flex shrink-0 items-center gap-0.5 p-1.5 pr-0">
              {onAttach ? (
                <IconButton
                  aria-label={label.attach}
                  title={label.attach}
                  size="sm"
                  onClick={onAttach}
                  className="size-8 text-fg-muted"
                >
                  <PlusIcon className="size-4.25" />
                </IconButton>
              ) : null}
              {/* A phone's keyboard has its own emojis: there the line keeps
                  the room for the placeholder. */}
              {emoji ? <span className="contents max-sm:hidden">{emoji}</span> : null}
            </span>
          ) : null}
          <textarea
            ref={fieldRef}
            data-slot="composer-input"
            value={value}
            onChange={(event) => onValueChange(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            disabled={disabled}
            rows={1}
            className={cn(
              // The placeholder keeps to one line, cut with an ellipsis, as in
              // `ChatComposer`: a browser without `field-sizing` (iOS Safari)
              // holds the field at one line and would clip a wrapped one.
              'field-sizing-content max-h-52 min-w-0 flex-1 resize-none bg-transparent text-fg outline-none placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:text-field-placeholder',
              ONE_LINE_FIELD,
              onAttach || emoji ? 'pl-1' : 'pl-4.5',
            )}
          />
          <span className="flex shrink-0 items-center gap-1 p-1.5">
            {dictation?.mic}
            <ComposerSendButton
              busy={busy}
              blocked={blocked}
              canSend={canSend}
              sendBlockedReason={sendBlockedReason}
              labels={label}
              onClick={submit}
              className="ml-1 size-8"
            >
              <ComposerSendGlyph busy={busy} />
            </ComposerSendButton>
          </span>
        </div>
      )}
    </div>
  );
  return <ComposerNoticeFrame notice={dictation?.notice}>{box}</ComposerNoticeFrame>;
}

/**
 * ComposerChoices — the row under a `ComposerPill`: what the run will use, as
 * quiet 28px choices that read left to right as where it runs and what it may
 * touch (`children`: the place, the repositories and branch, the permission
 * level), then, pushed to the right, who drives it (`engine`: the agent and
 * model, the effort). From 576px it is one line: when it runs out of room
 * the choices on the left give way, each truncating its label, and the
 * engine keeps its full width at the right edge. On a row 672px or wider
 * each choice keeps 72px, so a short label is not cut first. Narrower than
 * 576px (a phone, a pane beside the sidebar), a label cut to its icon says
 * nothing, so the row wraps instead: each choice keeps its label, and the
 * engine takes a line of its own, still at the right, when the choices
 * leave it no room. The row's own width decides, not the viewport's,
 * because the pane beside an open sidebar is narrower than the window.
 */
function ComposerChoices({
  engine,
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & { engine?: React.ReactNode }) {
  return (
    <div data-slot="composer-choices" className={cn('@container px-0.5', className)} {...props}>
      <div className="flex min-h-8.5 flex-wrap items-center gap-x-0.5 gap-y-1 @xl:flex-nowrap">
        <span className="contents [&_button]:max-w-full @xl:flex @xl:min-w-0 @xl:flex-1 @xl:items-center @xl:gap-0.5 @xl:[&_button]:min-w-0 @xl:[&_button]:shrink @2xl:[&_button]:min-w-18">
          {children}
        </span>
        {engine ? (
          <span className="ml-auto flex max-w-full shrink-0 items-center gap-0.5 [&_button]:max-w-full">
            {engine}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/**
 * ComposerToolButton — the 28px text trigger in the composer's foot row: an
 * optional 14px leading mark set on the label's capitals (`ICON_ON_CAPS`),
 * the label, a 12px chevron when it opens a menu.
 * Transparent at rest, the hover wash on hover and while its menu is open.
 * `tone="muted"` for a setting (permission level, effort) so the model, which
 * is the engine, reads darkest; `tone="warning"` for the one setting that
 * can change a machine unattended.
 */
function ComposerToolButton({
  icon,
  tone = 'default',
  chevron = true,
  open,
  className,
  children,
  ...props
}: React.ComponentProps<'button'> & {
  icon?: React.ReactNode;
  tone?: 'default' | 'muted' | 'warning';
  chevron?: boolean;
  open?: boolean;
}) {
  return (
    <button
      type="button"
      data-slot="composer-tool-button"
      data-tone={tone}
      data-popup-open={open ? '' : undefined}
      aria-expanded={open}
      className={cn(
        'flex h-(--control-h-sm) shrink-0 items-center gap-1.5 rounded-sm px-2 text-sm tracking-[-0.006em] whitespace-nowrap outline-none transition-colors duration-fast ease-standard hover:bg-hover-surface focus-visible:outline-2 focus-visible:outline-ring aria-expanded:bg-hover-surface data-popup-open:bg-hover-surface disabled:pointer-events-none disabled:opacity-40 [&_svg]:shrink-0',
        tone === 'default' && 'text-fg',
        tone === 'muted' && 'text-fg-muted',
        tone === 'warning' && 'text-warning',
        className,
      )}
      {...props}
    >
      <span className="truncate">
        {icon ? (
          <span className={cn(ICON_ON_CAPS, 'mr-1.5 [&>[data-slot=agent-mark]]:text-inherit')}>
            {icon}
          </span>
        ) : null}
        {children}
      </span>
      {chevron ? (
        <ChevronDownIcon className="size-3 opacity-60" strokeWidth={2.2} aria-hidden />
      ) : null}
    </button>
  );
}

/**
 * ComposerFile — one file a composer holds for the next message, as a 26px
 * chip on the control fill: its name, truncated past 220px, and the cross
 * that takes it off. `Composer` draws its attachments with it; a
 * `ChatComposer` whose files are not all images puts them in its
 * `attachments` slot.
 */
function ComposerFile({
  name,
  removeLabel,
  onRemove,
  className,
  ...props
}: Omit<React.ComponentProps<'span'>, 'children'> & {
  name: string;
  /** What a screen reader hears on the cross: "Remove trace.png". */
  removeLabel: string;
  onRemove?: () => void;
}) {
  return (
    <span
      data-slot="composer-file"
      className={cn(
        'flex h-[26px] max-w-[220px] items-center gap-1.5 rounded-sm bg-control pr-1 pl-2.25 text-xs text-fg-muted',
        className,
      )}
      {...props}
    >
      <span className="truncate">{name}</span>
      <button
        type="button"
        aria-label={removeLabel}
        title={removeLabel}
        onClick={onRemove}
        className="inline-flex size-[18px] shrink-0 items-center justify-center rounded-sm transition-colors duration-fast hover:bg-hover-surface hover:text-fg"
      >
        <XIcon className="size-3" />
      </button>
    </span>
  );
}

export { Composer, ComposerChoices, ComposerFile, ComposerPill, ComposerToolButton };
export type { ComposerAttachment, ComposerLabels };
