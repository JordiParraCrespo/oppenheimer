import {
  Button,
  optionLetter,
  QuestionOwnAnswer,
  QuestionPanel,
} from '@oppenheimer/design-system-web';
import type { ChatAnswer } from '@oppenheimer/shared/sessions';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UNANSWERED, useQuestionDraft } from '../hooks/use-question-draft';
import {
  forgetQuestionDraft,
  type QuestionCardId,
  type QuestionDraft,
} from '../lib/question-draft';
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

const answered = (answer: ChatAnswer | undefined) =>
  Boolean(answer && (answer.picks.length > 0 || answer.other?.trim()));

/**
 * The questions an agent stopped on (a session's `AskUserQuestion`, a bot's
 * `ask_user`), answered where the composer was, one at a time, as Claude
 * Code's terminal picker asks them, each under
 * the agent's tag for it. Focus lands on the first option as the panel
 * appears, so an option is picked by its letter or number at once, or by its row;
 * where the agent allows several, each toggles. The person may answer in
 * their own words instead (one choice) or as well (several), and Enter in
 * the field moves on. Picking the one choice moves on to the next question;
 * a lone question of one choice is answered by the pick itself, as the
 * picker does. Otherwise the last one is sent with Submit, all answers
 * together, and Dismiss is Escape, which the agent reads as declining.
 * Nothing reaches the agent until then, so moving back and forth changes
 * nothing there. `onAnswer` says whether the answers went, at once or when the
 * server has answered; when they could not, the panel stays, as it was, to be
 * sent again.
 *
 * With `card`, what is picked and written is kept on this device until a
 * server has said the answers or the dismissal landed or, where none does (a
 * session's terminal), until the chat's next card takes the place: leaving the
 * chat and coming back, or reloading, opens on the same question with the same
 * answers, also after a send that a dropped connection lost. Words written then take the focus, so
 * a letter typed next goes on with them and does not pick an option.
 */
export function ChatQuestionPicker({
  questions,
  card,
  onAnswer,
  onDismiss,
}: {
  questions: readonly ChatPickerQuestion[];
  /** Whose answers these are, to keep them; none for a reader with nothing to keep them under. */
  card?: QuestionCardId;
  onAnswer: (answers: ChatAnswer[]) => Settled;
  onDismiss: () => Settled;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useQuestionDraft(card, questions);
  // What went stays drawn until the card leaves, also once it is no longer kept.
  const [sending, setSending] = useState<QuestionDraft | null>(null);
  const sent = sending !== null;
  const { index, answers } = sending ?? draft;
  const [wordsKept] = useState(() => Boolean(answers[index]?.other?.trim()));
  const question = questions[index];
  if (!question) return null;
  const answer = answers[index] ?? UNANSWERED;
  const last = index === questions.length - 1;
  const ready = answers.every(answered);

  const { context, question: asked } = splitQuestion(question.question);

  function change(next: Partial<QuestionDraft>) {
    setDraft({ index, answers, ...next });
  }

  async function settle(settled: Settled) {
    const typed = typeof settled === 'boolean';
    const went = typed ? settled : await settled;
    if (!went) setSending(null);
    else if (!typed && card) forgetQuestionDraft(card);
  }

  const answersWith = (next: ChatAnswer) =>
    answers.map((current, i) => (i === index ? next : current));

  function submit(held: ChatAnswer[]) {
    if (sent || !held.every(answered)) return;
    setSending({ index, answers: held });
    void settle(onAnswer(held));
  }

  function pick(option: number) {
    if (sent) return;
    if (question?.multiSelect) {
      const picks = answer.picks.includes(option)
        ? answer.picks.filter((kept) => kept !== option)
        : [...answer.picks, option].sort((a, b) => a - b);
      change({ answers: answersWith({ ...answer, picks }) });
      return;
    }
    const held = answersWith({ picks: [option], other: null });
    change({ answers: held, index: last ? index : index + 1 });
    if (questions.length === 1) submit(held);
  }

  function goOn() {
    if (!answered(answer)) return;
    if (last) submit(answers);
    else change({ index: index + 1 });
  }

  return (
    <QuestionPanel
      autoFocus={!wordsKept}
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
          autoFocus={wordsKept}
          onFocus={(event) => {
            const end = event.target.value.length;
            event.target.setSelectionRange(end, end);
          }}
          value={answer.other ?? ''}
          disabled={sent}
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
          <span className="flex-1">
            {sent
              ? t('common.chat.question.sending')
              : t(
                  question.multiSelect
                    ? 'common.chat.question.several'
                    : 'common.chat.question.one',
                  { last: optionLetter(question.options.length - 1) },
                )}
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={sent}
            onClick={() => void settle(onDismiss())}
          >
            {t('common.chat.question.dismiss')}
          </Button>
          {last ? (
            <Button
              size="sm"
              disabled={!ready}
              pending={sent}
              pendingLabel={t('common.chat.question.sending')}
              onClick={() => submit(answers)}
            >
              {t('common.chat.question.submit', { count: questions.length })}
            </Button>
          ) : (
            <Button size="sm" disabled={!answered(answer)} onClick={goOn}>
              {t('common.chat.question.next')}
            </Button>
          )}
        </>
      }
    />
  );
}
