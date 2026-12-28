import { InboxMessageActions } from '@oppenheimer/design-system-web';
import type { InboxItem } from '@oppenheimer/frontend-consumer';
import type { ReactNode } from 'react';
import type { useAnswerDecision } from './hooks/use-answer-decision';
import { InboxPermissionAnswer } from './inbox-permission-answer';
import { InboxQuestionAnswer } from './inbox-question-answer';
import { toAnswers } from './lib/inbox-answer';

/**
 * How the session's wait is answered on the card: a permission dialog by one
 * of its options, a questionnaire one question at a time, and with neither,
 * Open session alone. Each decision's own picks start afresh (keyed by its
 * id). `alert` is a refused answer, `open` the Open session link.
 */
export function InboxSessionAnswer({
  decision,
  answer,
  alert,
  open,
}: {
  decision: Extract<InboxItem, { kind: 'session' }>['session']['decision'];
  answer: ReturnType<typeof useAnswerDecision>;
  alert: ReactNode;
  open: (variant: 'primary' | 'secondary') => ReactNode;
}) {
  if (decision?.kind === 'permission') {
    return (
      <>
        <InboxPermissionAnswer
          key={decision.id}
          decision={decision}
          pending={answer.pending}
          onChoose={(option) => answer.send({ id: decision.id, option })}
        />
        {alert}
        <InboxMessageActions>{open('secondary')}</InboxMessageActions>
      </>
    );
  }
  if (decision?.kind === 'question') {
    return (
      <InboxQuestionAnswer
        key={decision.id}
        decision={decision}
        pending={answer.pending}
        onSend={(answers) => answer.send({ id: decision.id, answers: toAnswers(answers) })}
        alert={alert}
        open={open('secondary')}
      />
    );
  }
  return (
    <>
      {alert}
      <InboxMessageActions>{open('primary')}</InboxMessageActions>
    </>
  );
}
