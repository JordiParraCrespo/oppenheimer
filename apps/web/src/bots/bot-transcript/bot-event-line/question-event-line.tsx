import { AnsweredQuestions, TraceEvent } from '@oppenheimer/design-system-web';
import { Check, X } from '@oppenheimer/design-system-web/icons';
import { readAnswer, splitQuestion } from '@oppenheimer/frontend-web';
import type { BotQuestionEvent } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';

/**
 * A decided card of questions as a trace line: answered with a check and
 * each question over its answer, dismissed with a plain cross.
 */
export function QuestionEventLine({ event }: { event: BotQuestionEvent }) {
  const { t } = useTranslation();
  const answered = event.outcome === 'answered';
  return (
    <>
      <TraceEvent
        icon={answered ? <Check /> : <X />}
        title={t(`bots.chat.question.${event.outcome}`, { summary: event.summary })}
      />
      {event.answers.length > 0 ? (
        <AnsweredQuestions
          items={event.answers.map(({ question, answer }) => ({
            ...splitQuestion(question),
            answer: readAnswer(answer),
          }))}
        />
      ) : null}
    </>
  );
}
