'use client';

import { ArrowUpIcon, PlusIcon } from 'lucide-react';
import type * as React from 'react';

import {
  ComposerFrame,
  ComposerRecorder,
  ComposerSendButton,
  ONE_LINE_FIELD,
  assignRef,
  useComposerSend,
} from '../internal/composer-send';
import { CommandField } from '../internal/command-field';
import type { DictationSlot } from './chat-composer-extras';
import { cn } from '../lib/utils';
import { IconButton } from './icon-button';

type ChatComposerLabels = {
  send: string;
  stop: string;
  attach: string;
  /** The field's accessible name, for a placeholder that changes or goes away. */
  field?: string;
};

const DEFAULT_CHAT_COMPOSER_LABELS: ChatComposerLabels = {
  send: 'Send',
  stop: 'Stop',
  attach: 'Add images',
};

/**
 * The send button's look: send is round ink and shows only once there is
 * something to send; Stop, the one control a reader reaches for while the
 * agent works, is a bare square in ink before the mic.
 */
function sendButtonClass(busy: boolean): string {
  return busy
    ? 'ml-1 size-8 bg-transparent text-fg hover:bg-chat-wash active:bg-chat-wash'
    : 'ml-1 size-8 bg-fg text-background hover:bg-fg/85 active:bg-fg/85';
}

/**
 * ChatComposer — the chat's composer (a bot's chat, a session read as a
 * chat, the side agent): one row in a card at the 16px radius with no border
 * until it takes focus (the plain border then, no ring), the field opening
 * at one line and growing to eight, with the mic and send at its end;
 * `tools` (the approval level) and `engine` (model, effort) are a quiet line
 * under the box, so it does not crowd the conversation above it. Send is a
 * round ink button that appears once there is something to send; while
 * `busy` it is the stop, a bare square in ink before the mic. Enter sends, Shift+Enter makes a new line; `onAltSubmit` gives
 * Alt+Enter a second way to send (a bot's "queue it for after" while
 * Enter steers the turn under way), named for the caller to say, and
 * `onEmptyEnter` gives the caller Enter on a field with nothing to send (a
 * session's chat sends the first message waiting in its queue).
 *
 * It shares the send rules and the send button with `Composer`, the prompt
 * box: `sendBlockedReason` keeps the draft writable and the send off, and
 * says why; `above` fuses a notice or a `ComposerStack` onto its top edge, which
 * squares to meet it. `inputRef` is the textarea, for a caller that moves
 * focus into it (on open, after a suggestion fills it).
 *
 * `dictation` (`DictationSlot`) works as in `Composer`: the mic before send,
 * the recorder in the row's place while dictating, the notice under the
 * box. Enter while it records ends the recording and puts the caret after
 * what was said; the next Enter sends it.
 *
 * Files ride a message: `onAttach` puts a round "+" at the start of the row
 * before the field; `attachments` are what the message
 * carries, in a row over the text: a bot's `ChatImage` tiles, a session's
 * `ComposerFile` chips. `allowEmpty` lets a message of files alone be sent.
 *
 * `caption` is a quiet line inside the box over everything else: where the
 * field's text came from when it is not a draft ("History 1/2" while a bot's
 * sent messages are being stepped through). It is told to a screen reader as
 * it changes.
 */
function ChatComposer({
  value,
  onValueChange,
  onSubmit,
  onStop,
  onAltSubmit,
  onEmptyEnter,
  busy = false,
  disabled = false,
  sendBlockedReason,
  placeholder,
  tools,
  engine,
  above,
  caption,
  attachments,
  onAttach,
  emoji,
  allowEmpty = false,
  inputRef,
  dictation,
  labels,
  command,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'onSubmit'> & {
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onStop?: () => void;
  /** Alt+Enter: a second way to send, under the same rules as Enter. */
  onAltSubmit?: (value: string) => void;
  /** Enter with nothing to send: the caller's, in place of Stop. */
  onEmptyEnter?: () => void;
  busy?: boolean;
  disabled?: boolean;
  /** Why the draft cannot be sent yet, though it can be written. Present: send is off and says this. */
  sendBlockedReason?: string;
  placeholder?: string;
  /** Before the spacer: what the run may touch (the approval level). */
  tools?: React.ReactNode;
  /** After the spacer: who answers and how hard it thinks (model, effort). */
  engine?: React.ReactNode;
  /** A notice or a `ComposerStack`, fused to the field's top edge. */
  above?: React.ReactNode;
  /** A quiet line inside the box over the field: where its text came from. */
  caption?: React.ReactNode;
  /** The files the message carries (`ChatImage`s, `ComposerFile`s), in a row over the text. */
  attachments?: React.ReactNode;
  /** Present: shows the round "+", first in the row. */
  onAttach?: () => void;
  /** An emoji button, after the "+" at the start of the row. */
  emoji?: React.ReactNode;
  /** Send with nothing written: what is attached is the message. */
  allowEmpty?: boolean;
  inputRef?: React.Ref<HTMLTextAreaElement>;
  dictation?: DictationSlot;
  /** The icon buttons' accessible names; any left out stay in English. */
  labels?: Partial<ChatComposerLabels>;
  /**
   * The `/command` the text starts with, marked the way a sent message marks
   * it (`ChatCommand`) while it is written. A prefix of `value`; anything
   * else is ignored.
   */
  command?: string;
}) {
  const label = { ...DEFAULT_CHAT_COMPOSER_LABELS, ...labels };
  const { blocked, canSend, submit, onKeyDown, fieldRef } = useComposerSend({
    value,
    busy,
    disabled,
    sendBlockedReason,
    allowEmpty,
    onSubmit,
    onStop,
    onAltSubmit,
    onEmptyEnter,
    // While a recording is open, Enter ends it and sends nothing.
    settle: dictation?.recorder ? dictation.finish : undefined,
  });

  // Send comes in only once there is something to send: an empty box shows
  // no send. Stop and a blocked send (which says why) stay.
  const sendShown = busy || blocked || canSend;
  const field = (
    <CommandField
      inputRef={(node) => {
        fieldRef.current = node;
        assignRef(inputRef, node);
      }}
      data-slot="chat-composer-input"
      value={value}
      command={command}
      onChange={(event) => onValueChange(event.target.value)}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      aria-label={label.field}
      disabled={disabled}
      rows={1}
      wrapperClassName="flex-1"
      // Grows with what is written, from its opening lines (`min-h`, since
      // `field-sizing-content` overrides `rows`) to eight, then scrolls. The
      // placeholder keeps to one line, clipped: `field-sizing-content` sizes
      // to it too, so a long suggestion would otherwise open a second line.
      className="field-sizing-content max-h-52 resize-none bg-transparent text-fg outline-none placeholder:overflow-hidden placeholder:whitespace-nowrap placeholder:text-field-placeholder"
      box={cn('w-full', ONE_LINE_FIELD, 'pr-0', onAttach || emoji ? 'pl-1' : 'pl-4.5')}
    />
  );
  const mic = dictation?.mic ? <span className="ml-1 flex">{dictation.mic}</span> : null;
  const sendButton = sendShown ? (
    <ComposerSendButton
      busy={busy}
      blocked={blocked}
      canSend={canSend}
      sendBlockedReason={sendBlockedReason}
      labels={label}
      onClick={submit}
      className={sendButtonClass(busy)}
    >
      {busy ? (
        <span aria-hidden className="size-3.5 rounded-[3px] bg-current" />
      ) : (
        <ArrowUpIcon className="size-4" strokeWidth={2.2} />
      )}
    </ComposerSendButton>
  ) : null;
  // Stop is a bare square before the mic, as in a messaging app; send, when
  // there is something to send, comes after it.
  const send = busy ? (
    <>
      {sendButton}
      {mic}
    </>
  ) : (
    <>
      {mic}
      {sendButton}
    </>
  );
  const paperclip = onAttach ? (
    <IconButton
      aria-label={label.attach}
      title={label.attach}
      size="sm"
      shape="pill"
      onClick={onAttach}
      disabled={disabled}
      className="size-8 text-fg-muted hover:text-fg"
    >
      <PlusIcon className="size-4" />
    </IconButton>
  ) : null;
  // The live region stays mounted, empty without a caption: a screen reader
  // reads a change inside a region it already knows, not one that arrives with its text.
  const captioned = (
    <div aria-live="polite">
      {caption ? (
        <div
          data-slot="chat-composer-caption"
          className="px-3 pt-2.5 text-xs text-fg-muted"
        >
          {caption}
        </div>
      ) : null}
    </div>
  );
  const attached = attachments ? (
    <div
      data-slot="chat-composer-attachments"
      className="flex flex-wrap gap-2.5 px-3 pt-3"
    >
      {attachments}
    </div>
  ) : null;
  const recorder = dictation?.recorder ? (
    <ComposerRecorder
      data-slot="chat-composer-recorder"
      className="w-full"
      onEnter={submit}
    >
      {dictation.recorder}
    </ComposerRecorder>
  ) : null;

  const box = (
    <ComposerFrame above={above}>
      <div
        data-slot="chat-composer"
        data-disabled={disabled || undefined}
        data-above={above ? '' : undefined}
        className={cn(
          'flex flex-col rounded-xl border border-border-subtle bg-card transition-[border-color] duration-fast ease-standard has-focus-visible:border-border data-above:rounded-t-none data-above:border-t-border-subtle data-disabled:opacity-50',
          // The recorder bar is the box while it listens: one edge, not two.
          recorder && 'border-transparent bg-transparent',
          className,
        )}
        {...props}
      >
        {recorder ?? (
          <>
            {captioned}
            {attached}
            <div className="flex items-end">
              {paperclip || emoji ? (
                <span className="flex shrink-0 items-center gap-0.5 p-1.5 pr-0">
                  {paperclip}
                  {emoji}
                </span>
              ) : null}
              {field}
              <span className="flex shrink-0 items-center gap-1 p-1.5">{send}</span>
            </div>
          </>
        )}
      </div>
      {tools || engine ? (
        <div data-slot="chat-composer-meta" className="@container/composer-meta flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 px-4.5 pt-1.5 text-[12.5px] text-fg-muted">
          {tools}
          <span className="ml-auto flex items-center gap-2">{engine}</span>
        </div>
      ) : null}
    </ComposerFrame>
  );
  if (!dictation?.notice) return box;
  return (
    <div data-slot="chat-composer-dictation" className="flex flex-col gap-2">
      {box}
      <div className="mx-5">{dictation.notice}</div>
    </div>
  );
}

export { ChatComposer };
export type { ChatComposerLabels };
