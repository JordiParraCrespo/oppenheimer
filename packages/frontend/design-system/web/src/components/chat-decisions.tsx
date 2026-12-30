'use client';

import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, MessageCircleIcon } from 'lucide-react';
import * as React from 'react';

import { cn } from '../lib/utils';
import { Badge } from './badge';
import { IconButton } from './icon-button';

/**
 * What the agent cannot go on without (Chat Components, Decisions). A
 * blocking request takes the composer's place as a card on a hairline. An
 * approval has a 12px radius, the request at 15px medium, what it would touch,
 * then numbered `ChoiceRow`s; a question has its own form, below. The number
 * keys pick a row, and only while focus is inside the card, so typing
 * elsewhere never answers for the person.
 *
 * - `ApprovalPanel`: may the agent do this? Recommended first, stop
 *   everything last; the detail is a command, a file, a tool or the app it
 *   would drive (`detail`). Escape is `onDismiss`, the agent's own Esc.
 *   `tone="caution"` tints the card amber for a request worth a second
 *   look (a recursive delete, a force push); `picked` fills the row the
 *   person chose while the agent takes it, and `disabled` holds the rest.
 * - `QuestionPanel`: the agent asks; picking an option advances. It stands on
 *   the composer's radius: the question in regular weight, and what the agent
 *   says before it asks (`context`) under it in quiet ink. Each option is a
 *   letter on a soft tile, its label, and what it means on the line under it;
 *   a picked one stands on the wash with a check at its end. Its letter picks
 *   it as its number does, and moves the focus to it; `onValueChange` hears
 *   which, since a letter may be the start of a word. `note` marks one
 *   ("Recommended") in blue.
 *   The person's own answer (`QuestionOwnAnswer`) is a box under them. A long
 *   question scrolls in the card, its buttons staying at the foot.
 *   Where the agent allows several, `value` is the set of picks and each row
 *   (and its key) toggles. `header` is the agent's short tag for the
 *   question ("Scope"), over it; `autoFocus` puts focus on the picked row, or
 *   the first, as it appears, so the keys answer without a click first, or on the person's
 *   own answer where one is begun. A person writing in another field keeps it.
 * - `ChoiceRow`: one numbered choice: an 18px ring with the number in mono,
 *   the label at 14px medium and its line in subtle ink. `tone` rings the
 *   number in the action blue (the recommended one) or red (stop).
 */
function DecisionCard({
  slot,
  shape = 'card',
  tone = 'default',
  status,
  title,
  aside,
  onPick,
  onDismiss,
  count,
  lettered = false,
  autoFocus = false,
  step,
  busy = false,
  className,
  children,
}: {
  slot: string;
  /** `caution`: an amber hairline and wash, for a request worth a second look. */
  tone?: 'default' | 'caution';
  /** Escape inside the card. */
  onDismiss?: () => void;
  /** `fused`: open at the bottom, to sit on the composer's top edge. */
  shape?: 'card' | 'fused';
  /** A line over the title (the waiting state and why). */
  status?: React.ReactNode;
  title: React.ReactNode;
  aside?: React.ReactNode;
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
  /** An answer is on its way. If it comes back, the focus it cost comes back with it. */
  busy?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const shown = React.useRef({ step, busy });
  React.useEffect(() => {
    if (autoFocus && !midSentence(document.activeElement)) focusStart(ref.current);
  }, [autoFocus]);
  React.useEffect(() => {
    const stepped = shown.current.step !== step;
    if (!stepped && shown.current.busy === busy) return;
    shown.current = { step, busy };
    if (stepped && ref.current) ref.current.scrollTop = 0;
    if (busy) return;
    const focused = document.activeElement;
    // Elsewhere on the page (a composer, when another tab moved the card on) it stays where the person is.
    const inside = ref.current?.contains(focused);
    const lost = !focused || focused === document.body || (inside && focused.matches(':disabled'));
    // On to another request with the focus in the card: a choice of the one before is none of this one's,
    // and words begun here are gone on with, whichever control was pressed to come to them.
    const elsewhere = stepped && inside && (focused?.matches(CHOICES) || ownWords(ref.current));
    if (lost || elsewhere) focusStart(ref.current);
  }, [step, busy]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the number keys are a shortcut to the buttons inside, which carry the roles.
    <div
      ref={ref}
      role="group"
      data-slot={slot}
      data-tone={tone}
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
      className={cn(
        'flex flex-col gap-2.5 border bg-card px-3.5 transition-colors duration-base',
        tone === 'caution' ? 'border-warning/45 bg-warning-surface/50' : 'border-border-subtle',
        shape === 'card' ? 'rounded-lg py-3' : 'animate-appear rounded-t-lg border-b-0 pt-3 pb-2.5',
        className,
      )}
    >
      {status}
      <div className="flex items-start gap-3">
        <span className="flex-1 text-[15px] leading-[1.35] font-medium text-fg">{title}</span>
        {aside}
      </div>
      {children}
    </div>
  );
}

/** Whether the person is writing in a field: a card that took the focus then would read the next letter as a pick. */
function midSentence(focused: Element | null): boolean {
  if (focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement) return focused.value.trim() !== '';
  return focused instanceof HTMLElement && focused.isContentEditable && focused.textContent?.trim() !== '';
}

const CHOICES = '[data-slot="choice-row"], [data-slot="question-option"]';

const choicesOf = (card: HTMLElement) => card.querySelectorAll<HTMLElement>(CHOICES);

/** The field of the person's own answer, when it has words. */
function ownWords(card: HTMLElement | null): HTMLElement | null {
  const own = card?.querySelector<HTMLTextAreaElement>('textarea[data-slot="question-own-answer"]');
  return own?.value.trim() ? own : null;
}

/**
 * Where the person goes on: their own answer when it has words, which a key
 * would otherwise replace with a pick; else the choice they made, so Enter
 * takes no other; else the first.
 */
function focusStart(card: HTMLElement | null) {
  if (!card) return;
  const own = ownWords(card);
  // Under a long question it may be out of sight in the card.
  if (own) return own.focus();
  const choices = [...choicesOf(card)];
  const start = choices.find((choice) => choice.ariaPressed === 'true') ?? choices[0];
  start?.focus({ preventScroll: true });
}

type ChoiceTone = 'default' | 'primary' | 'danger';

function choiceNumberTone(selected: boolean, tone: ChoiceTone): string {
  if (selected) return 'border-fg bg-fg text-canvas';
  if (tone === 'primary') return 'border-primary text-primary';
  if (tone === 'danger') return 'border-danger text-danger';
  return 'border-border text-fg-muted';
}

function ChoiceRow({
  n,
  label,
  description,
  tone = 'default',
  selected = false,
  className,
  ...props
}: Omit<React.ComponentProps<'button'>, 'type' | 'children'> & {
  n: number;
  label: React.ReactNode;
  description?: React.ReactNode;
  tone?: ChoiceTone;
  selected?: boolean;
}) {
  return (
    <button
      type="button"
      data-slot="choice-row"
      aria-pressed={selected}
      className={cn(
        'flex w-full items-start gap-2.5 rounded-sm px-2 py-1.5 text-left text-fg outline-none transition-colors duration-instant hover:bg-hover-surface focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'bg-hover-surface',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden
        className={cn(
          'figures flex size-4.5 shrink-0 items-center justify-center rounded-pill border font-mono text-[11px]',
          choiceNumberTone(selected, tone),
        )}
      >
        {n}
      </span>
      <span className="min-w-0 flex-1 text-[14px] leading-[1.35] break-words">
        <span className="font-medium">{label}</span>
        {description ? <span className="ml-1.5 text-[13px] text-fg-subtle">{description}</span> : null}
      </span>
      {selected ? <CheckIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" /> : null}
    </button>
  );
}

type Choice = { label: React.ReactNode; description?: React.ReactNode; tone?: ChoiceTone };

type ApprovalProps = {
  /** "Run this command?" */
  title: React.ReactNode;
  /** Who asks, after the title in subtle ink ("Bash"). */
  tool?: React.ReactNode;
  /** "1/2" when several requests wait, as a mono tag. */
  position?: React.ReactNode;
  /** `ApprovalCommand`, `ApprovalFile` or `ApprovalApp`. */
  detail?: React.ReactNode;
  choices: readonly Choice[];
  onChoose: (index: number) => void;
  /** Escape: the agent's own Esc, which refuses. */
  onDismiss?: () => void;
  tone?: 'default' | 'caution';
  /** The row the person chose, filled while the agent takes it. */
  picked?: number | null;
  /** No row takes a press (once one was chosen). */
  disabled?: boolean;
  /** Focus the first choice as the panel appears, so its number keys answer at once, unless the person is writing in a field. */
  autoFocus?: boolean;
  /** A line under the choices: a note field, what the keys do, where the answer stands. */
  foot?: React.ReactNode;
  className?: string;
};

function Approval({
  slot,
  shape,
  status,
  title,
  tool,
  position,
  detail,
  choices,
  onChoose,
  onDismiss,
  tone,
  picked = null,
  disabled = false,
  autoFocus,
  foot,
  className,
}: ApprovalProps & { slot: string; shape: 'card' | 'fused'; status?: React.ReactNode }) {
  return (
    <DecisionCard
      slot={slot}
      shape={shape}
      tone={tone}
      status={status}
      onDismiss={disabled ? undefined : onDismiss}
      autoFocus={autoFocus}
      title={
        <>
          {title} {tool ? <span className="ml-1 text-[13px] font-normal text-fg-subtle">{tool}</span> : null}
        </>
      }
      aside={
        position ? (
          <span className="figures flex h-4.5 items-center rounded-xs bg-hover-surface px-1.5 font-mono text-[11px] text-fg-muted">
            {position}
          </span>
        ) : null
      }
      count={choices.length}
      onPick={disabled ? undefined : onChoose}
      className={className}
    >
      {detail}
      <div className="flex flex-col gap-0.5">
        {choices.map((c, i) => (
          <ChoiceRow
            // biome-ignore lint/suspicious/noArrayIndexKey: the choices are numbered by place.
            key={i}
            n={i + 1}
            label={c.label}
            description={c.description}
            tone={c.tone}
            selected={picked === i}
            disabled={disabled}
            className={disabled && picked !== i ? 'opacity-55' : undefined}
            onClick={() => onChoose(i)}
          />
        ))}
      </div>
      {foot ? <div className="flex items-center gap-2 text-[13px] text-fg-muted">{foot}</div> : null}
    </DecisionCard>
  );
}

function ApprovalPanel(props: ApprovalProps) {
  return <Approval slot="approval-panel" shape="card" {...props} />;
}

/**
 * ComposerApproval — the same request fused onto the composer's top edge
 * (`Composer above`), where a bot's chat asks while the composer stays to
 * answer it another way ("Or tell Release Bot what to do instead"). Over the
 * title a 12.5px line says it is waiting: an amber dot and `waiting` ("Needs
 * input") on the left, `reason` ("Ask for approval is on") on the right.
 */
function ComposerApproval({
  waiting = 'Needs input',
  reason,
  ...props
}: ApprovalProps & { waiting?: React.ReactNode; reason?: React.ReactNode }) {
  return (
    <Approval
      slot="composer-approval"
      shape="fused"
      status={
        <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
          <span aria-hidden className="size-1.5 shrink-0 rounded-pill bg-warning" />
          {waiting}
          <span className="flex-1" />
          {reason}
        </div>
      }
      {...props}
    />
  );
}

/** The command an approval would run, on the hover wash in mono. */
function ApprovalCommand({ className, ...props }: React.ComponentProps<'pre'>) {
  return (
    <pre
      data-slot="approval-command"
      className={cn('m-0 rounded-sm bg-hover-surface px-2.5 py-2 font-mono text-[12.5px] leading-normal break-words whitespace-pre-wrap', className)}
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
    <div data-slot="approval-app" className="flex items-center gap-2.5 rounded-sm bg-hover-surface px-2.5 py-2">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-xs bg-card text-fg-muted [&_svg]:size-3.5">{icon}</span>
      <span className="flex flex-col gap-px text-[13px]">
        <span className="font-medium">{name}</span>
        {description ? <span className="text-fg-muted">{description}</span> : null}
      </span>
    </div>
  );
}

type QuestionLabels = { previous: string; next: string; of: (n: number, total: number) => string };

type QuestionChoice = {
  label: React.ReactNode;
  description?: React.ReactNode;
  /** What sets this one apart, as a blue chip after its label ("Recommended"). */
  note?: React.ReactNode;
};

/** The key an option is picked by, on its tile: A for the first. */
const optionLetter = (index: number) => String.fromCharCode(65 + index);

function QuestionOption({
  letter,
  option,
  selected,
  onClick,
}: {
  letter: string;
  option: QuestionChoice;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-slot="question-option"
      aria-pressed={selected}
      aria-keyshortcuts={letter}
      onClick={onClick}
      className={cn(
        'flex w-full items-start gap-3 rounded-lg p-2.5 text-left text-fg outline-none transition-colors duration-instant hover:bg-hover-surface focus-visible:bg-hover-surface focus-visible:ring-1 focus-visible:ring-border',
        selected && 'bg-hover-surface',
      )}
    >
      <span
        aria-hidden
        className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-hover-surface text-[14px] text-fg-muted"
      >
        {letter}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 text-[15px] leading-[1.35]">
          <span className="min-w-0 break-words">{option.label}</span>
          {option.note ? (
            <Badge variant="neutral" className="bg-info-surface font-medium text-info">
              {option.note}
            </Badge>
          ) : null}
        </span>
        {option.description ? (
          <span className="text-[13.5px] leading-[1.45] text-pretty break-words text-fg-muted">{option.description}</span>
        ) : null}
      </span>
      {selected ? <CheckIcon aria-hidden strokeWidth={1.75} className="size-4.5 shrink-0 self-center text-fg-muted" /> : null}
    </button>
  );
}

/**
 * The person's own answer, under a `QuestionPanel`'s options: a quiet box that
 * grows with what is written. Its edge darkens while it is written in.
 */
function QuestionOwnAnswer({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="question-own-answer"
      rows={2}
      className={cn(
        'block field-sizing-content max-h-40 min-h-16 w-full resize-none rounded-lg border border-border-subtle bg-transparent px-3.5 py-2.5 text-[15px] leading-[1.4] text-fg outline-none transition-colors duration-instant placeholder:text-fg-muted hover:border-border focus:border-border-strong disabled:cursor-not-allowed disabled:opacity-50',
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
  options: readonly QuestionChoice[];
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
      status={
        header || stepper ? (
          <div className="-mb-1.5 flex items-center gap-3 text-[13.5px] text-fg-muted">
            {header ? (
              <span className="flex min-w-0 items-center gap-1.5">
                <MessageCircleIcon aria-hidden className="size-3.5 shrink-0" />
                <span className="truncate">{header}</span>
              </span>
            ) : null}
            {stepper}
          </div>
        ) : undefined
      }
      title={
        <span className="flex flex-col gap-1.5 font-normal text-pretty break-words">
          <span className="text-[17px]">{question}</span>
          {context ? <span className="text-[13.5px] leading-normal text-fg-muted">{context}</span> : null}
        </span>
      }
      count={options.length}
      onPick={onValueChange}
      lettered
      autoFocus={autoFocus}
      step={index}
      busy={busy}
      // A long question scrolls in the card, clear of the bars and a composer around it, rather than run off a short window.
      className={cn(
        'max-h-[max(16rem,calc(100dvh-14rem))] scroll-pb-20 gap-3 overflow-y-auto rounded-xl px-4.5 py-4 *:shrink-0',
        className,
      )}
    >
      {/* Out to the rows' own padding, so the tiles stand under the question's first letter. */}
      <div className="-mx-2.5 flex flex-col gap-0.5">
        {options.map((o, i) => (
          <QuestionOption
            // biome-ignore lint/suspicious/noArrayIndexKey: the options are numbered by place.
            key={i}
            letter={optionLetter(i)}
            option={o}
            selected={Array.isArray(value) ? value.includes(i) : value === i}
            onClick={() => onValueChange(i, false)}
          />
        ))}
      </div>
      {answer}
      {foot ? (
        <div className="sticky -bottom-4 -mx-4.5 -mt-3 -mb-4 flex flex-wrap items-center justify-end gap-2 bg-card px-4.5 pt-3 pb-4 text-[13px] text-fg-muted">
          {foot}
        </div>
      ) : null}
    </DecisionCard>
  );
}

export { ApprovalApp, ApprovalCommand, ApprovalFile, ApprovalPanel, ChoiceRow, ComposerApproval, optionLetter, QuestionOwnAnswer, QuestionPanel };
export type { Choice, QuestionChoice, QuestionLabels };
