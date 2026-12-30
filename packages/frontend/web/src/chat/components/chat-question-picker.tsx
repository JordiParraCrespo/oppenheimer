import {
  Button,
  optionLetter,
  QuestionOwnAnswer,
  QuestionPanel,
} from '@oppenheimer/design-system-web';
import { useTimeout } from '@oppenheimer/frontend-core/react';
import type { ChatAnswer } from '@oppenheimer/shared/sessions';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UNANSWERED, useQuestionDraft } from '../hooks/use-question-draft';
import { type QuestionCardId, type QuestionDraft, questionDrafts } from '../lib/question-draft';
import { readOptionLabel, splitQuestion } from '../lib/question-text';

/** A question the picker asks: the shape of Claude Code's `AskUserQuestion`, which a bot's `ask_user` shares. */
export interface ChatPickerQuestion {
  /** The tag over it ("Scope"). */
  header: string | null;
  question: string;
  /** Several options may be picked. */
  multiSelect: boolean;
  options: readonly { label: string; description: string | null }[];
}

/**
 * Whether it went. A server's word for it is a promise; a plain `true` is only
 * that it was typed towards the agent's terminal, which can still lose it.
 */
type Settled = boolean | Promise<boolean>;

/**
 * How long a dismissal typed into a terminal holds the panel: the agent's
 * dialog can take the key for something else, and the question then stays.
 */
const DISMISSAL_HOLD_MS = 10_000;

const answered = (answer: ChatAnswer | undefined) =>
  Boolean(answer && (answer.picks.length > 0 || answer.other?.trim()));

/**
 * The questions an agent stopped on (a session's `AskUserQuestion`, a bot's
 * `ask_user`), answered where the composer was, one at a time, as Claude
 * Code's terminal picker asks them, each under
 * the agent's tag for it. Focus lands on the option already picked, or
 * the first, as the panel appears, unless the person is writing in another field, so an option is
 * picked by its letter or number at once, or by its row; where the agent allows several, each toggles. The person may answer in
 * their own words instead (one choice) or as well (several), and Enter in
 * the field moves on. Picking the one choice moves on to the next question;
 * a lone question of one choice is answered by the pick itself, as the
 * picker does, except by its letter: that may be the first of a word, so it
 * marks the option and Enter sends it. Otherwise the last one is sent with
 * Send answers, all together, and Dismiss is Escape, which the agent reads as declining.
 * Nothing reaches the agent until then, so moving back and forth changes
 * nothing there. `onAnswer` says whether the answers went, at once or when the
 * server has answered; when they could not, the panel stays, as it was, to be
 * sent again. So it does when `onDropped` is called, for keys that turn out not
 * to have been typed. No Dismiss is drawn without `onDismiss`, where nothing can
 * decline.
 *
 * With `card`, what is picked and written is kept on this device until a
 * server has said the answers or the dismissal landed or, where none does (a
 * session's terminal), until the chat's next card takes the place: leaving the
 * chat and coming back, or reloading, opens on the same question with the same
 * answers, also after a send that a dropped connection lost. A question with
 * words written opens on them, so a letter typed next goes on with them and
 * does not pick an option.
 */
export function ChatQuestionPicker({
  questions,
  card,
  answerMax,
  onAnswer,
  onDismiss,
}: {
  questions: readonly ChatPickerQuestion[];
  /** Whose answers these are, to keep them; none for a reader with nothing to keep them under. */
  card?: QuestionCardId;
  /** The longest answer in their own words the asker takes, where it has a limit. */
  answerMax?: number;
  onAnswer: (answers: ChatAnswer[], onDropped: () => void) => Settled;
  onDismiss?: (onDropped: () => void) => Settled;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useQuestionDraft(card, questions);
  // What is on its way stays drawn until the card leaves, also once it is no longer kept.
  const [held, setHeld] = useState<
    (QuestionDraft & { going: 'answers' | 'dismissal'; typed: boolean }) | null
  >(null);
  const release = () => setHeld(null);
  useTimeout(held?.going === 'dismissal' && held.typed ? held : null, DISMISSAL_HOLD_MS, release);
  const sent = held?.going === 'answers';
  const { index, answers } = held ?? draft;
  const question = questions[index];
  if (!question) return null;
  const answer = answers[index] ?? UNANSWERED;
  const last = index === questions.length - 1;
  const missing = answers.findIndex((given) => !answered(given));
  const ready = missing === -1;

  const { context, question: asked } = splitQuestion(question.question);

  function hint(): string {
    if (sent) return t('common.chat.question.sending', { count: questions.length });
    // The stepper lets a question be passed over: say which one Send waits for.
    if (last && !ready && missing !== index) {
      return t('common.chat.question.missing', { n: missing + 1 });
    }
    return t(question?.multiSelect ? 'common.chat.question.several' : 'common.chat.question.one', {
      last: optionLetter((question?.options.length ?? 1) - 1),
    });
  }

  function change(next: Partial<QuestionDraft>) {
    setDraft({ index, answers, ...next });
  }

  async function send(going: 'answers' | 'dismissal', ask: () => Settled, given = answers) {
    // Bound here: by the time it lands, the tab may be another account's.
    const forget = card && questionDrafts.sending(card.chatId, questionDrafts.read(card.chatId));
    const settled = ask();
    if (typeof settled === 'boolean') {
      if (settled) setHeld({ index, answers: given, going, typed: true });
      return;
    }
    setHeld({ index, answers: given, going, typed: false });
    if (await settled) forget?.();
    else release();
  }

  const answersWith = (next: ChatAnswer) =>
    answers.map((current, i) => (i === index ? next : current));

  function submit(given: ChatAnswer[]) {
    if (held || !given.every(answered)) return;
    void send('answers', () => onAnswer(given, release), given);
  }

  function pick(option: number, byLetter: boolean) {
    if (held) return;
    if (question?.multiSelect) {
      const picks = answer.picks.includes(option)
        ? answer.picks.filter((kept) => kept !== option)
        : [...answer.picks, option].sort((a, b) => a - b);
      change({ answers: answersWith({ ...answer, picks }) });
      return;
    }
    const given = answersWith({ picks: [option], other: null });
    change({ answers: given, index: last ? index : index + 1 });
    if (questions.length === 1 && !byLetter) submit(given);
  }

  function goOn() {
    if (!answered(answer)) return;
    if (last) submit(answers);
    else change({ index: index + 1 });
  }

  return (
    <QuestionPanel
      autoFocus
      busy={held !== null}
      header={question.header ?? undefined}
      context={context}
      question={asked}
      options={question.options.map((option) => {
        const { label, recommended } = readOptionLabel(option.label);
        return {
          label,
          description: option.description ?? undefined,
          note: recommended ? t('common.chat.question.recommended') : undefined,
        };
      })}
      value={question.multiSelect ? answer.picks : (answer.picks[0] ?? null)}
      onValueChange={pick}
      index={index}
      total={questions.length}
      onPrevious={() => change({ index: index - 1 })}
      onNext={() => change({ index: index + 1 })}
      labels={{
        previous: t('common.chat.question.previous'),
        next: t('common.chat.question.nextQuestion'),
        of: (n, total) => t('common.chat.question.of', { n, total }),
      }}
      answer={
        <QuestionOwnAnswer
          onFocus={(event) => {
            const end = event.target.value.length;
            event.target.setSelectionRange(end, end);
          }}
          value={answer.other ?? ''}
          disabled={held !== null}
          maxLength={answerMax}
          onChange={(event) => {
            const other = event.target.value;
            // One choice is the option or the words, never both.
            change({
              answers: answersWith({ picks: question.multiSelect ? answer.picks : [], other }),
            });
          }}
          onKeyDown={(event) => {
            // The words go to the picker on one line, so Enter is never a newline here.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            goOn();
          }}
          placeholder={t('common.chat.question.ownAnswer')}
          aria-label={t('common.chat.question.ownAnswerLabel')}
        />
      }
      foot={
        <>
          <span className="flex-1">{hint()}</span>
          {onDismiss ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={held !== null}
              pending={held?.going === 'dismissal'}
              onClick={() => void send('dismissal', () => onDismiss(release))}
            >
              {t('common.chat.question.dismiss')}
            </Button>
          ) : null}
          {last ? (
            <Button
              size="sm"
              disabled={!ready || held !== null}
              pending={sent}
              pendingLabel={t('common.chat.question.sending', { count: questions.length })}
              onClick={() => submit(answers)}
            >
              {t('common.chat.question.submit', { count: questions.length })}
            </Button>
          ) : (
            <Button size="sm" disabled={!answered(answer) || held !== null} onClick={goOn}>
              {t('common.chat.question.next')}
            </Button>
          )}
        </>
      }
    />
  );
}
