'use client';

import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, ClipboardListIcon, MessageCircleIcon, ShieldIcon, TriangleAlertIcon } from 'lucide-react';
import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import * as React from 'react';

import { cn } from '../lib/utils';
import { Badge } from './badge';
import { IconButton } from './icon-button';

/**
 * What the agent cannot go on without (Chat Components, Decisions). A
 * blocking request takes the composer's place, or stands over a bot's, as a
 * card on a hairline with the composer's radius. A quiet line says who or what
 * asks, then the request at 17px in regular weight, then one `ChoiceRow` per
 * choice: its key on a soft tile, its label, and what it means on the line
 * under it. The chosen one stands on the wash with a check at its end. A long
 * request scrolls in the card, its foot staying in sight. The card's own keys
 * (numbers, a question's letters) pick a row only while focus is inside it, so
 * typing elsewhere never answers for the person.
 *
 * - `ApprovalPanel`: may the agent do this? Recommended first, stop
 *   everything last, each on its number; the detail is a command, a file, a
 *   tool or the app it would drive (`detail`). A choice with a `shortcut`
 *   shows that key instead; whoever draws the panel listens for it, and
 *   decides where it is heard.
 *   Escape is `onDismiss`, the agent's own Esc. `caution` is an amber mark and
 *   a line over the detail, in sight however long that is, for a request worth
 *   a second look (a recursive delete, a force push); `picked` marks the row
 *   the person chose while the agent takes it, or while a note for it is
 *   written, and `disabled` holds the rest.
 * - `QuestionPanel`: the agent asks; picking an option advances. What it says
 *   before it asks (`context`) is under the question in quiet ink. The options
 *   are lettered: a letter picks one as its number does, and moves the focus
 *   to it; `onValueChange` hears which, since a letter may be the start of a
 *   word. `note` marks one ("Recommended") in blue.
 *   The person's own answer (`QuestionOwnAnswer`) is a box under them.
 *   Where the agent allows several, `value` is the set of picks and each row
 *   (and its key) toggles. `header` is the agent's short tag for the
 *   question ("Scope"), over it; `autoFocus` puts focus on the picked row, or
 *   the first, as it appears, so the keys answer without a click first, or on the person's
 *   own answer where one is begun. A person writing in another field keeps it.
 * - `FormPanel`: the agent asks for several things at once, each a field. Its
 *   words and the fields' labels share one line, the fields' boxes another, out
 *   by their own padding, so what is typed starts under its label.
 * - `DecisionChoices`: the rows alone, for a request drawn in another frame
 *   (the Inbox's card), each on its number; a row that goes somewhere is a
 *   link (`render`).
 */
function DecisionCard({
  slot,
  header,
  title,
  onPick,
  onDismiss,
  count,
  lettered = false,
  autoFocus = false,
  step,
  busy = false,
  className,
  'aria-label': ariaLabel,
  foot,
  children,
}: {
  slot: string;
  /** Escape inside the card. */
  onDismiss?: () => void;
  /** A `DecisionHeader`, over the title. */
  header?: React.ReactNode;
  title: React.ReactNode;
  /** A key picked a choice; `byLetter` when it was the choice's letter. */
  onPick?: (index: number, byLetter: boolean) => void;
  count: number;
  /** The choices are lettered: A picks the first, as 1 does. */
  lettered?: boolean;
  /** Focus the card's start (`focusStart`) once mounted, unless the person is mid-sentence in a field. */
  autoFocus?: boolean;
  /**
   * Which of several requests the card shows. When it changes under the focus
   * (a choice of the one before, a Next that became a disabled Send, any
   * control when the new one has words begun), focus
   * goes to the start of the new one, so the keys go on working.
   */
  step?: number;
  /**
   * The choices are held: an answer is on its way, or its note is being
   * written. Released, the focus goes back to the choice that was held.
   */
  busy?: boolean;
  className?: string;
  /** What the card is, to a screen reader; its title when left out. */
  'aria-label'?: string;
  /** What the keys do, and the buttons: held in sight while a long request scrolls. */
  foot?: React.ReactNode;
  children: React.ReactNode;
}) {
  const titleId = React.useId();
  const ref = React.useRef<HTMLDivElement>(null);
  const shown = React.useRef({ step, busy });
  const held = React.useRef(-1);
  React.useEffect(() => {
    if (autoFocus && !midSentence(document.activeElement)) focusStart(ref.current);
  }, [autoFocus]);
  React.useEffect(() => {
    const stepped = shown.current.step !== step;
    if (!stepped && shown.current.busy === busy) return;
    shown.current = { step, busy };
    if (stepped && ref.current) ref.current.scrollTop = 0;
    if (busy) {
      held.current = pressedChoice(ref.current);
      return;
    }
    const focused = document.activeElement;
    // Elsewhere on the page (a composer, when another tab moved the card on) it stays where the person is.
    const inside = ref.current?.contains(focused);
    const lost = !focused || focused === document.body || (inside && focused.matches(':disabled'));
    // On to another request with the focus in the card: a choice of the one before is none of this one's,
    // and words begun here are gone on with, whichever control was pressed to come to them.
    const elsewhere = stepped && inside && (focused?.matches(CHOICES) || ownWords(ref.current));
    if (lost || elsewhere) focusStart(ref.current, stepped ? -1 : held.current);
  }, [step, busy]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the number keys are a shortcut to the buttons inside, which carry the roles.
    <div
      ref={ref}
      role="group"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : titleId}
      data-slot={slot}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape' && onDismiss) {
          event.preventDefault();
          onDismiss();
          return;
        }
        if (!onPick || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
        // ⌘C copies and ⌘1 changes tab: neither answers.
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const byLetter = lettered && /^[a-z]$/i.test(event.key);
        const n = byLetter ? event.key.toUpperCase().charCodeAt(0) - 64 : Number(event.key);
        if (Number.isInteger(n) && n >= 1 && n <= count) {
          event.preventDefault();
          onPick(n - 1, byLetter);
          // Enter then takes the lettered one, not the row the focus was on.
          if (byLetter) choicesOf(event.currentTarget)[n - 1]?.focus();
        }
      }}
      // A long request scrolls in the card, clear of the bars and a composer around it, rather than run off a short window.
      // Where more than 14rem stands around it, the screen says how much (`--decision-around`).
      className={cn(
        'flex max-h-[max(16rem,calc(100dvh-var(--decision-around,14rem)))] scroll-pb-20 flex-col gap-3 overflow-y-auto rounded-xl border border-border-subtle bg-card px-4.5 py-4 *:shrink-0',
        className,
      )}
    >
      {header}
      <div id={titleId} className="text-[17px] leading-[1.35] text-pretty break-words text-fg">
        {title}
      </div>
      {children}
      {foot ? (
        <div className="sticky -bottom-4 -mx-4.5 -mt-3 -mb-4 flex flex-wrap items-center justify-end gap-2 bg-card px-4.5 pt-3 pb-4 text-[13px] text-fg-muted">
          {foot}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Who or what asks, in quiet ink over the request, and at its end which of
 * several it is, or the tool's name. It wraps, so neither is ever cut.
 */
function DecisionHeader({ icon, children, end }: { icon: React.ReactNode; children?: React.ReactNode; end?: React.ReactNode }) {
  return (
    <div className="-mb-1.5 flex flex-wrap items-center gap-x-3 text-[13.5px] text-fg-muted">
      {children ? (
        <span className="flex min-w-0 items-start gap-1.5 [&_svg]:mt-[0.27em] [&_svg]:size-3.5 [&_svg]:shrink-0">
          {icon}
          <span className="min-w-0 break-words">{children}</span>
        </span>
      ) : null}
      {end}
    </div>
  );
}

/** Whether the person is writing in a field: a card that took the focus then would read the next letter as a pick. */
function midSentence(focused: Element | null): boolean {
  if (focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement) return focused.value.trim() !== '';
  return focused instanceof HTMLElement && focused.isContentEditable && focused.textContent?.trim() !== '';
}

const CHOICES = '[data-slot="choice-row"]';

const choicesOf = (card: HTMLElement) => card.querySelectorAll<HTMLElement>(CHOICES);

/** The place of the choice that is marked; -1 when none is. */
const pressedChoice = (card: HTMLElement | null) =>
  card ? [...choicesOf(card)].findIndex((choice) => choice.ariaPressed === 'true') : -1;

/** The field of the person's own answer, when it has words. */
function ownWords(card: HTMLElement | null): HTMLElement | null {
  const own = card?.querySelector<HTMLTextAreaElement>('textarea[data-slot="question-own-answer"]');
  return own?.value.trim() ? own : null;
}

/**
 * Where the person goes on: their own answer when it has words, which a key
 * would otherwise replace with a pick; else the choice they made, so Enter
 * takes no other; else the one that was `held`, an answer that came back; else
 * the first.
 */
function focusStart(card: HTMLElement | null, held = -1) {
  if (!card) return;
  const own = ownWords(card);
  // Under a long question it may be out of sight in the card.
  if (own) return own.focus();
  const pressed = pressedChoice(card);
  const start = pressed === -1 ? held : pressed;
  choicesOf(card)[Math.max(0, start)]?.focus({ preventScroll: true });
}

type Choice = {
  label: React.ReactNode;
  description?: React.ReactNode;
  /** What sets this one apart, as a blue chip after its label ("Recommended"). */
  note?: React.ReactNode;
};

/** One choice: its key on a soft tile, its label, and what it means under it. One that goes somewhere is a link: `render` it as one. */
function ChoiceRow({
  shortcut,
  label,
  description,
  note,
  selected = false,
  className,
  render,
  ...props
}: Omit<useRender.ComponentProps<'button'>, 'type' | 'children'> &
  Choice & {
    /** The key that picks it, as its tile shows it ("A", "1"). */
    shortcut: string;
    selected?: boolean;
  }) {
  return useRender({
    defaultTagName: 'button',
    render,
    state: { slot: 'choice-row' },
    props: mergeProps<'button'>(
      {
        ...(render ? {} : { type: 'button', 'aria-pressed': selected }),
        'aria-keyshortcuts': shortcut,
        className: cn(
        'flex w-full items-start gap-3 rounded-lg p-2.5 text-left text-fg outline-none transition-colors duration-instant hover:bg-hover-surface focus-visible:bg-hover-surface focus-visible:ring-1 focus-visible:ring-border disabled:pointer-events-none',
        selected ? 'bg-hover-surface' : 'disabled:opacity-55',
        className,
      ),
      children: (
        <>
      <span
        aria-hidden
        className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-hover-surface text-[14px] text-fg-muted"
      >
        {shortcut}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* 20px lines in 4px of padding: the first one stands on the tile's 28 however many follow. */}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 text-[15px] leading-5">
          <span className="min-w-0 break-words">{label}</span>
          {note ? (
            <Badge variant="neutral" className="bg-info-surface font-medium text-info">
              {note}
            </Badge>
          ) : null}
        </span>
        {description ? (
          <span className="text-[13.5px] leading-[1.45] text-pretty break-words text-fg-muted">{description}</span>
        ) : null}
      </span>
      {selected ? <CheckIcon aria-hidden strokeWidth={1.75} className="size-4.5 shrink-0 self-center text-fg-muted" /> : null}
        </>
      ),
      },
      props,
    ),
  });
}

/**
 * The rows, out to their own padding, so the tiles stand under the request's
 * first letter. A box over or under them (`ApprovalCommand`,
 * `QuestionOwnAnswer`) goes out as far, so the card has one line for its words
 * and one for its boxes. A `slot` makes them answers of the Inbox's deck, which
 * `DecisionChoices` alone are: a chat opened on a card there has panels whose
 * rows wear other keys, and a digit must not press them.
 */
function Choices({ slot, children }: { slot?: string; children: React.ReactNode }) {
  return (
    <div data-slot={slot} className="-mx-2.5 flex flex-col gap-0.5">
      {children}
    </div>
  );
}

type ApprovalChoice = Choice & {
  /** A key of its own ("Y"), which whoever draws the panel listens for; without one, its number, which `ApprovalPanel` hears, and the Inbox's deck for `DecisionChoices` alone. */
  shortcut?: string;
  /** What the row goes to, as a link element; it is no answer, so `onChoose` never hears it. */
  render?: useRender.ComponentProps<'button'>['render'];
};

type DecisionChoicesProps = {
  choices: readonly ApprovalChoice[];
  onChoose: (index: number) => void;
  /** The row the person chose; none at -1. */
  picked?: number;
  /** No row takes a press; a link still goes where it goes. */
  disabled?: boolean;
};

/** The rows of an `ApprovalPanel`, or of a `DecisionChoices`, whose `slot` they carry. */
function ApprovalRows({
  choices,
  onChoose,
  picked,
  disabled = false,
  slot,
}: DecisionChoicesProps & { slot?: string }) {
  return (
    <Choices slot={slot}>
      {choices.map(({ shortcut, render, ...choice }, i) => (
        <ChoiceRow
          // biome-ignore lint/suspicious/noArrayIndexKey: the choices are numbered by place.
          key={i}
          {...choice}
          shortcut={shortcut ?? String(i + 1)}
          render={render}
          selected={picked === i}
          {...(render ? {} : { disabled, onClick: () => onChoose(i) })}
        />
      ))}
    </Choices>
  );
}

function DecisionChoices(props: DecisionChoicesProps) {
  return <ApprovalRows {...props} slot="decision-choices" />;
}

function ApprovalPanel({
  header,
  end,
  title,
  detail,
  caution,
  choices,
  onChoose,
  onDismiss,
  picked,
  disabled = false,
  autoFocus,
  foot,
  className,
  'aria-label': ariaLabel,
}: {
  /** Who asks, or with what, over the title ("Bash"). */
  header?: React.ReactNode;
  /** At the header's end: "1/2" when several requests wait, the tool's name; in mono. */
  end?: React.ReactNode;
  /** "Run this command?" */
  title: React.ReactNode;
  /** `ApprovalCommand`, `ApprovalFile` or `ApprovalApp`. */
  detail?: React.ReactNode;
  /** Why this one is worth a second look ("this can delete work"). */
  caution?: React.ReactNode;
  choices: readonly ApprovalChoice[];
  onChoose: (index: number) => void;
  /** Escape: the agent's own Esc, which refuses. */
  onDismiss?: () => void;
  /** The row the person chose, marked while the agent takes it or a note for it is written; none at -1. */
  picked?: number;
  /** No row takes a press (one was chosen, or its note is being written). */
  disabled?: boolean;
  /** Focus the first choice as the panel appears, so its keys answer at once, unless the person is writing in a field. */
  autoFocus?: boolean;
  /** What the keys do, where the answer stands, a note's field. */
  foot?: React.ReactNode;
  className?: string;
  'aria-label'?: string;
}) {
  const ownKeys = choices.some((choice) => choice.shortcut);
  return (
    <DecisionCard
      slot="approval-panel"
      aria-label={ariaLabel}
      header={
        header || end ? (
          <DecisionHeader
            icon={<ShieldIcon aria-hidden />}
            end={end ? <span className="figures ml-auto min-w-0 break-all font-mono text-xs text-fg-subtle">{end}</span> : null}
          >
            {header}
          </DecisionHeader>
        ) : null
      }
      title={title}
      count={choices.length}
      onPick={disabled || ownKeys ? undefined : onChoose}
      onDismiss={disabled ? undefined : onDismiss}
      autoFocus={autoFocus}
      busy={disabled}
      foot={foot}
      className={className}
    >
      {caution ? (
        <p className="m-0 flex items-start gap-1.5 text-[13.5px] leading-[1.45] text-fg">
          <TriangleAlertIcon aria-hidden className="mt-[0.2em] size-3.5 shrink-0 text-warning" />
          {caution}
        </p>
      ) : null}
      {detail}
      <ApprovalRows choices={choices} onChoose={onChoose} picked={picked} disabled={disabled} />
    </DecisionCard>
  );
}

/** The command an approval would run, on the hover wash in mono. */
function ApprovalCommand({ className, ...props }: React.ComponentProps<'pre'>) {
  return (
    <pre
      data-slot="approval-command"
      className={cn('m-0 rounded-lg bg-hover-surface px-3.5 py-2.5 font-mono text-[13px] leading-normal break-words whitespace-pre-wrap', className)}
      {...props}
    />
  );
}

/** The file an approval would read or change: its name over its folder in mono. */
function ApprovalFile({ name, folder }: { name: React.ReactNode; folder?: React.ReactNode }) {
  return (
    <div data-slot="approval-file" className="flex flex-col gap-0.5">
      <span className="text-[15px] font-medium">{name}</span>
      {folder ? <span className="font-mono text-[11.5px] text-fg-subtle">{folder}</span> : null}
    </div>
  );
}

/** The app computer use would drive: its mark on a tile, its name and what it may do. */
function ApprovalApp({ icon, name, description }: { icon: React.ReactNode; name: React.ReactNode; description?: React.ReactNode }) {
  return (
    <div data-slot="approval-app" className="flex items-center gap-2.5 rounded-lg bg-hover-surface px-3.5 py-2.5">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-xs bg-card text-fg-muted [&_svg]:size-3.5">{icon}</span>
      <span className="flex flex-col gap-px text-[13px]">
        <span className="font-medium">{name}</span>
        {description ? <span className="text-fg-muted">{description}</span> : null}
      </span>
    </div>
  );
}

type QuestionLabels = { previous: string; next: string; of: (n: number, total: number) => string };

/** The key an option is picked by, on its tile: A for the first. */
const optionLetter = (index: number) => String.fromCharCode(65 + index);

/**
 * The person's own words, under a card's choices (an answer to a question, a
 * note with a refusal): a quiet box that grows with what is written. Its edge darkens while it is written in.
 */
function QuestionOwnAnswer({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="question-own-answer"
      rows={2}
      className={cn(
        '-mx-2.5 block field-sizing-content max-h-40 min-h-16 w-[calc(100%+1.25rem)] resize-none rounded-lg border border-border-subtle bg-transparent p-2.5 text-[15px] leading-[1.4] text-fg outline-none transition-colors duration-instant placeholder:text-fg-muted hover:border-border focus:border-border-strong disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger aria-invalid:focus:border-danger',
        className,
      )}
      {...props}
    />
  );
}

function QuestionPanel({
  header,
  context,
  question,
  options,
  value,
  onValueChange,
  index,
  total,
  onPrevious,
  onNext,
  answer,
  foot,
  labels,
  autoFocus,
  busy = false,
  className,
}: {
  /** The agent's short tag for the question ("Scope"), over it. */
  header?: React.ReactNode;
  /** What the agent says before it asks, under the question. */
  context?: React.ReactNode;
  question: React.ReactNode;
  options: readonly Choice[];
  /** The pick, or the picks when several are allowed. */
  value: number | readonly number[] | null;
  /** A row was pressed, or its key: the pick, or the pick to toggle. `byLetter` when its letter was typed. */
  onValueChange: (index: number, byLetter: boolean) => void;
  /** Which question this is, from 0, of `total`; with both the stepper shows. */
  index?: number;
  total?: number;
  onPrevious?: () => void;
  onNext?: () => void;
  /** The free answer, a `QuestionOwnAnswer` ("Or type your own answer…"). */
  answer?: React.ReactNode;
  /** The note and the buttons (Cancel, Next). */
  foot?: React.ReactNode;
  labels?: Partial<QuestionLabels>;
  /** Focus an own answer already begun, else the option picked, else the first, as the panel appears, unless the person is writing in another field. */
  autoFocus?: boolean;
  /** The answers, or a dismissal, are on their way: the stepper holds. */
  busy?: boolean;
  className?: string;
}) {
  const label = { previous: 'Previous question', next: 'Next question', of: (n: number, t: number) => `${n} of ${t}`, ...labels };
  const stepper =
    index !== undefined && total !== undefined && total > 1 ? (
      <span className="-mr-1.5 ml-auto flex items-center gap-0.5">
        <IconButton size="sm" aria-label={label.previous} disabled={busy || index === 0} onClick={onPrevious}>
          <ChevronLeftIcon />
        </IconButton>
        <span className="tabular-nums">{label.of(index + 1, total)}</span>
        <IconButton size="sm" aria-label={label.next} disabled={busy || index === total - 1} onClick={onNext}>
          <ChevronRightIcon />
        </IconButton>
      </span>
    ) : null;
  return (
    <DecisionCard
      slot="question-panel"
      header={
        header || stepper ? (
          <DecisionHeader icon={<MessageCircleIcon aria-hidden />} end={stepper}>
            {header}
          </DecisionHeader>
        ) : null
      }
      title={
        <span className="flex flex-col gap-1.5">
          {question}
          {context ? <span className="text-[13.5px] leading-normal text-fg-muted">{context}</span> : null}
        </span>
      }
      count={options.length}
      onPick={onValueChange}
      lettered
      autoFocus={autoFocus}
      step={index}
      busy={busy}
      foot={foot}
      className={className}
    >
      <Choices>
        {options.map((option, i) => (
          <ChoiceRow
            // biome-ignore lint/suspicious/noArrayIndexKey: the options are numbered by place.
            key={i}
            {...option}
            shortcut={optionLetter(i)}
            selected={Array.isArray(value) ? value.includes(i) : value === i}
            onClick={() => onValueChange(i, false)}
          />
        ))}
      </Choices>
      {answer}
    </DecisionCard>
  );
}

/** The box's border and its 9px: what a `FormPanelField`'s label takes, so it stands over the words typed. */
const FIELD_INSET = 'px-2.5';

function FormPanel({
  header,
  title,
  description,
  foot,
  children,
}: {
  /** Who asks, over the title. */
  header: React.ReactNode;
  title: string;
  /** What the agent says before the fields. */
  description?: React.ReactNode;
  /** The buttons (Not now, Send). */
  foot: React.ReactNode;
  /** `FormPanelField`s, two to a row where the card is wide enough. */
  children: React.ReactNode;
}) {
  return (
    <DecisionCard
      slot="form-panel"
      aria-label={title}
      header={<DecisionHeader icon={<ClipboardListIcon aria-hidden />}>{header}</DecisionHeader>}
      title={
        <span className="flex flex-col gap-1.5">
          {title}
          {description ? (
            <span className="text-[13.5px] leading-normal whitespace-pre-wrap text-fg-muted">{description}</span>
          ) : null}
        </span>
      }
      count={0}
      foot={foot}
      className="@container"
    >
      <div className="-mx-2.5 grid grid-cols-1 gap-x-3 gap-y-4 pt-1 pb-3 @md:grid-cols-2">{children}</div>
    </DecisionCard>
  );
}

/** One field of a `FormPanel`: its label, its box, what is wrong with it. */
function FormPanelField({
  htmlFor,
  label,
  hint,
  error,
  invalid = false,
  wide = false,
  children,
}: {
  htmlFor: string;
  label: React.ReactNode;
  /** After the label, quiet ("Optional"). */
  hint?: React.ReactNode;
  /** A `FieldError`, under the box. */
  error?: React.ReactNode;
  invalid?: boolean;
  /** The card's whole width: a paragraph. */
  wide?: boolean;
  /** The control, its box padded 9px at the sides (`px-2.25`). */
  children: React.ReactNode;
}) {
  return (
    <div data-slot="form-panel-field" data-invalid={invalid || undefined} className={cn('flex min-w-0 flex-col gap-1.5', wide && '@md:col-span-2')}>
      <label htmlFor={htmlFor} className={cn('flex items-baseline gap-2 text-[13.5px]', invalid ? 'text-danger' : 'text-fg', FIELD_INSET)}>
        <span className="min-w-0 break-words">{label}</span>
        {hint ? <span className="shrink-0 text-fg-subtle">{hint}</span> : null}
      </label>
      {children}
      <div className={cn('empty:hidden', FIELD_INSET)}>{error}</div>
    </div>
  );
}

export { ApprovalApp, ApprovalCommand, ApprovalFile, ApprovalPanel, DecisionChoices, FormPanel, FormPanelField, optionLetter, QuestionOwnAnswer, QuestionPanel };
export type { Choice, QuestionLabels };
