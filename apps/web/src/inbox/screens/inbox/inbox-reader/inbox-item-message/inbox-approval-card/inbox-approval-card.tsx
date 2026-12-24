import {
  Button,
  InboxMessage,
  InboxMessageActions,
  InboxMessageBody,
  InboxMessageFacts,
} from '@oppenheimer/design-system-web';
import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { useDecideBotApproval } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { InboxCopy } from '../../../../../lib/inbox-copy';
import { inboxVisit } from '../../../../../lib/inbox-visit';
import { InboxKindIcon } from '../inbox-kind-icon';
import { InboxApprovalRequest } from './inbox-approval-request';

/**
 * A bot's approval in the pane: what it wants to run (the tool, and
 * `InboxApprovalRequest`), and Approve or Deny through the bot's own decision endpoint.
 * Answering brings the next item; the bot's chat is a link away.
 */
export function InboxApprovalCard({
  item,
  copy,
  from,
  age,
}: {
  item: Extract<InboxItem, { kind: 'approval' }>;
  copy: InboxCopy;
  from: string;
  age: string;
}) {
  const { t } = useTranslation();
  const decide = useDecideBotApproval();
  const { approval } = item;
  // The decision whose request is in flight: its button says so, the other waits.
  const inFlight = decide.isPending ? (decide.variables?.decision ?? null) : null;
  const answer = (decision: 'approve' | 'deny') =>
    decide.mutate(
      { id: approval.botId, approvalId: approval.id, decision },
      {
        onSuccess: () => {
          inboxVisit.answered(item.key);
        },
      },
    );

  return (
    <InboxMessage
      icon={<InboxKindIcon kind="approval" />}
      sender={copy.sender}
      meta={from}
      title={copy.title}
      age={age}
    >
      <InboxMessageBody>{copy.body}</InboxMessageBody>
      <InboxMessageFacts>
        <span className="font-mono">{approval.tool}</span>
      </InboxMessageFacts>
      <InboxApprovalRequest approval={approval} />
      {decide.error ? (
        <ErrorAlert
          error={decide.error}
          fallback={t('inbox.card.answerFailed')}
          onDismiss={decide.reset}
        />
      ) : null}
      <InboxMessageActions>
        <Button
          pending={inFlight === 'approve'}
          pendingLabel={t('inbox.approval.approving')}
          disabled={inFlight !== null}
          onClick={() => answer('approve')}
        >
          {t('inbox.approval.approve')}
        </Button>
        <Button
          variant="secondary"
          pending={inFlight === 'deny'}
          pendingLabel={t('inbox.approval.denying')}
          disabled={inFlight !== null}
          onClick={() => answer('deny')}
        >
          {t('inbox.approval.deny')}
        </Button>
        <Button
          variant="secondary"
          render={<Link to="/bots/$botId" params={{ botId: approval.botId }} />}
        >
          {t('inbox.approval.openChat')}
        </Button>
      </InboxMessageActions>
    </InboxMessage>
  );
}
