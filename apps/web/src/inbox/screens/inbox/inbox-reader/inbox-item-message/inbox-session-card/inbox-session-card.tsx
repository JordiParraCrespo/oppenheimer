import {
  AgentMark,
  Button,
  InboxMessage,
  InboxMessageBody,
  InboxMessageFacts,
} from '@oppenheimer/design-system-web';
import { type InboxItem, sessionAgentLabel } from '@oppenheimer/frontend-consumer';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { InboxCopy } from '../../../../../lib/inbox-copy';
import { InboxKindIcon } from '../inbox-kind-icon';
import { useAnswerDecision } from './hooks/use-answer-decision';
import { InboxSessionAnswer } from './inbox-session-answer';
import { InboxSessionFailure } from './inbox-session-failure';

/**
 * A session waiting on you, in the pane. What its agent waits on, when the
 * host could read it, is answered here (`InboxSessionAnswer`), with Open
 * session as the last answer, to answer in the terminal instead. A failed launch
 * says why it failed, as its page does; otherwise the answer is Open
 * session. Done on the dock puts the card away without answering: the agent
 * keeps waiting, and the session is still there to answer in.
 *
 * The card stays mounted for the session while its decision changes (the
 * pane keys it by session), so an answer refused as stale keeps its error
 * over the decision the session now waits on.
 */
export function InboxSessionCard({
  item,
  copy,
  from,
  age,
}: {
  item: Extract<InboxItem, { kind: 'session' }>;
  copy: InboxCopy;
  from: string;
  age: string;
}) {
  const { t } = useTranslation();
  const answer = useAnswerDecision(item);
  const { session } = item;
  const { decision } = session;

  const sessionLink = <Link to="/sessions/$sessionId" params={{ sessionId: session.id }} />;
  const open = (variant: 'primary' | 'secondary') => (
    <Button variant={variant} render={sessionLink}>
      {t('inbox.session.open')}
    </Button>
  );
  const alert = answer.error ? (
    <ErrorAlert
      // A permission's boxes stand out from its words, and so does this one.
      className={decision?.kind === 'permission' ? '-mx-2.5' : undefined}
      error={answer.error}
      fallback={t('inbox.session.answerFailed')}
      onDismiss={answer.reset}
    />
  ) : null;

  return (
    <InboxMessage
      icon={<InboxKindIcon kind="session" />}
      sender={copy.sender}
      meta={from}
      title={copy.title}
      age={age}
    >
      {session.lifecycle === 'failed' ? (
        <InboxSessionFailure session={session} fallback={copy.body} />
      ) : (
        <InboxMessageBody>{copy.body}</InboxMessageBody>
      )}
      <InboxMessageFacts>
        <span className="flex items-center gap-1.5 [&_svg]:size-3.5">
          <AgentMark agent={session.agent} />
          {sessionAgentLabel(session.agent)}
        </span>
        {session.scopeLabel && !decision ? (
          <span className="font-mono">{session.scopeLabel}</span>
        ) : null}
      </InboxMessageFacts>
      <InboxSessionAnswer
        sessionLink={sessionLink}
        decision={decision}
        answer={answer}
        alert={alert}
        open={open}
      />
    </InboxMessage>
  );
}
