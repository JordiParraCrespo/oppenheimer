'use client';

import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, PencilIcon } from 'lucide-react';
import * as React from 'react';

import { cn } from '../lib/utils';
import { Badge } from './badge';
import { IconButton } from './icon-button';

/**
 * What the agent cannot go on without (Chat Components, Decisions). A
 * blocking request takes the composer's place as a card: 12px radius on a
 * hairline, the request at 15px medium, what it would touch, then numbered
 * `ChoiceRow`s. The number keys pick a row, and only while focus is inside
 * the card, so typing elsewhere never answers for the person.
 *
 * - `ApprovalPanel`: may the agent do this? Recommended first, stop
 *   everything last; the detail is a command, a file, a tool or the app it
 *   would drive (`detail`). Escape is `onDismiss`, the agent's own Esc.
 *   `tone="caution"` tints the card amber for a request worth a second
 *   look (a recursive delete, a force push); `picked` fills the row the
 *   person chose while the agent takes it, and `disabled` holds the rest.
 * - `QuestionPanel`: the agent asks; picking an option advances. It stands on
 *   the composer's radius. What the agent says before it asks (`context`) is
 *   in quiet ink, so the question itself is what reads first. Each option is
 *   its number on a tile, its label, and what it means on the line under it;
 *   a picked one fills its tile with a check. `note` marks one ("Recommended").
 *   The person's own answer (`QuestionOwnAnswer`) is the list's last row.
 *   Where the agent allows several, `value` is the set of picks and each row
 *   (and its number key) toggles. `header` is the agent's short tag for the
 *   question ("Scope"), over it; `autoFocus` puts focus on its first row as
 *   it appears, so the number keys answer without a click first.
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
  autoFocus = false,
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
  onPick?: (index: number) => void;
  count: number;
  /** Focus the first choice once mounted. */
  autoFocus?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (autoFocus) ref.current?.querySelector<HTMLElement>('[data-slot="choice-row"], [data-slot="question-option"]')?.focus({ preventScroll: true });
  }, [autoFocus]);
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
        const n = Number(event.key);
        if (Number.isInteger(n) && n >= 1 && n <= count) {
          event.preventDefault();
          onPick(n - 1);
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
      <span className="min-w-0 flex-1 text-[14px] leading-[1.35]">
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
  /** Focus the first choice as the panel appears, so its number keys answer at once. */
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
  /** What sets this one apart, as a quiet chip after its label ("Recommended"). */
  note?: React.ReactNode;
};

/** The row every answer stands on, an option's or the person's own: a tile, then the words. */
const ANSWER_ROW = 'group/answer flex w-full items-start gap-3 rounded-sm px-2 py-2 text-left text-fg';

function AnswerTile({ filled, children }: { filled: boolean; children: React.ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn(
        'figures flex size-5.5 shrink-0 items-center justify-center rounded-xs border font-mono text-[11px] transition-colors duration-instant [&_svg]:size-3',
        filled ? 'border-fg bg-fg text-canvas' : 'border-border-subtle bg-card text-fg-muted group-hover/answer:border-border',
      )}
    >
      {children}
    </span>
  );
}

function QuestionOption({
  n,
  option,
  selected,
  onClick,
}: {
  n: number;
  option: QuestionChoice;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-slot="question-option"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        ANSWER_ROW,
        'outline-none transition-colors duration-instant hover:bg-hover-surface focus-visible:bg-hover-surface focus-visible:ring-1 focus-visible:ring-border-strong',
        selected && 'bg-hover-surface',
      )}
    >
      <AnswerTile filled={selected}>{selected ? <CheckIcon strokeWidth={2.5} /> : n}</AnswerTile>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-h-5.5 flex-wrap items-center gap-x-2 gap-y-1 text-[14px] leading-[1.4] font-medium">
          <span className="min-w-0 break-words">{option.label}</span>
          {option.note ? <Badge variant="neutral">{option.note}</Badge> : null}
        </span>
        {option.description ? (
          <span className="text-[13px] leading-[1.45] text-pretty break-words text-fg-muted">{option.description}</span>
        ) : null}
      </span>
    </button>
  );
}

/**
 * The person's own answer, as the last row of a `QuestionPanel`'s options: one
 * line that grows with what is written. Its tile fills once there are words,
 * as a picked option's does.
 */
function QuestionOwnAnswer({ className, value, ...props }: Omit<React.ComponentProps<'textarea'>, 'value'> & { value: string }) {
  const filled = value.trim() !== '';
  return (
    <label
      data-slot="question-own-answer"
      className={cn(
        ANSWER_ROW,
        'cursor-text transition-colors duration-instant hover:bg-hover-surface has-focus-visible:bg-hover-surface has-focus-visible:ring-1 has-focus-visible:ring-border-strong has-disabled:cursor-not-allowed has-disabled:opacity-50',
        filled && 'bg-hover-surface',
      )}
    >
      <AnswerTile filled={filled}>
        <PencilIcon />
      </AnswerTile>
      <textarea
        rows={1}
        value={value}
        className={cn(
          'field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent py-px text-[14px] leading-[1.4] outline-none placeholder:text-fg-muted',
          className,
        )}
        {...props}
      />
    </label>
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
  className,
}: {
  /** The agent's short tag for the question ("Scope"), over it. */
  header?: React.ReactNode;
  /** What the agent says before it asks, over the question. */
  context?: React.ReactNode;
  question: React.ReactNode;
  options: readonly QuestionChoice[];
  /** The pick, or the picks when several are allowed. */
  value: number | readonly number[] | null;
  /** A row was pressed: the pick, or the pick to toggle. */
  onValueChange: (index: number) => void;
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
  /** Focus the first option as the panel appears. */
  autoFocus?: boolean;
  className?: string;
}) {
  const label = { previous: 'Previous question', next: 'Next question', of: (n: number, t: number) => `${n} of ${t}`, ...labels };
  const stepper =
    index !== undefined && total !== undefined && total > 1 ? (
      <span className="-mr-1.5 ml-auto flex items-center gap-0.5">
        <IconButton size="sm" aria-label={label.previous} disabled={index === 0} onClick={onPrevious}>
          <ChevronLeftIcon />
        </IconButton>
        <span className="tabular-nums">{label.of(index + 1, total)}</span>
        <IconButton size="sm" aria-label={label.next} disabled={index === total - 1} onClick={onNext}>
          <ChevronRightIcon />
        </IconButton>
      </span>
    ) : null;
  return (
    <DecisionCard
      slot="question-panel"
      status={
        header || stepper ? (
          <div className="-mb-1 flex items-center gap-3 text-[12.5px] text-fg-muted">
            {header ? <span className="min-w-0 truncate">{header}</span> : null}
            {stepper}
          </div>
        ) : undefined
      }
      title={
        <span className="flex flex-col gap-2.5 text-pretty break-words">
          {context ? <span className="text-[14px] leading-normal font-normal text-fg-muted">{context}</span> : null}
          <span>{question}</span>
        </span>
      }
      count={options.length}
      onPick={onValueChange}
      autoFocus={autoFocus}
      className={cn('gap-3 rounded-xl px-4 py-3.5', className)}
    >
      {/* Out to the rows' own padding, so the tiles stand under the question's first letter. */}
      <div className="-mx-2 flex flex-col gap-0.5">
        {options.map((o, i) => (
          <QuestionOption
            // biome-ignore lint/suspicious/noArrayIndexKey: the options are numbered by place.
            key={i}
            n={i + 1}
            option={o}
            selected={Array.isArray(value) ? value.includes(i) : value === i}
            onClick={() => onValueChange(i)}
          />
        ))}
        {answer}
      </div>
      {foot ? <div className="flex flex-wrap items-center gap-2 text-[13px] text-fg-muted">{foot}</div> : null}
    </DecisionCard>
  );
}

export { ApprovalApp, ApprovalCommand, ApprovalFile, ApprovalPanel, ChoiceRow, ComposerApproval, QuestionOwnAnswer, QuestionPanel };
export type { Choice, QuestionChoice, QuestionLabels };
