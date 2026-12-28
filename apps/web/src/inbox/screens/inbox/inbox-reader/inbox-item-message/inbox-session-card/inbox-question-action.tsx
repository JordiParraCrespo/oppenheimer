import { Button } from '@oppenheimer/design-system-web';
import type { SessionQuestionDecision } from '@oppenheimer/shared/schemas/session-decision';
import { useTranslation } from 'react-i18next';
import { type InboxAnswer, isAnswered } from './lib/inbox-answer';

/**
 * What moves a questionnaire on: Send answers on the review (no `question`),
 * Next on a question of several picks or one already answered, and nothing on
 * a single choice, where the pick itself moves on.
 */
export function InboxQuestionAction({
  question,
  answer,
  ready,
  pending,
  onNext,
  onSend,
}: {
  /** The question asked now; none on the review after the last. */
  question: SessionQuestionDecision['questions'][number] | undefined;
  answer: InboxAnswer;
  /** Every question is answered. */
  ready: boolean;
  pending: boolean;
  onNext: () => void;
  onSend: () => void;
}) {
  const { t } = useTranslation();
  if (!question) {
    return (
      <Button
        disabled={!ready}
        pending={pending}
        pendingLabel={t('inbox.session.sending')}
        onClick={onSend}
      >
        {t('inbox.session.send')}
      </Button>
    );
  }
  if (!question.multiSelect && !isAnswered(answer)) return null;
  return (
    <Button disabled={!isAnswered(answer)} onClick={onNext}>
      {t('inbox.question.next')}
    </Button>
  );
}
