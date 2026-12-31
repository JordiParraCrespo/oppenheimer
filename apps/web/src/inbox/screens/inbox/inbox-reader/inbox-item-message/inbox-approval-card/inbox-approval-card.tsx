import { DecisionChoices, InboxMessage } from '@oppenheimer/design-system-web';
import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { useDecideBotApproval } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { InboxCopy } from '../../../../../lib/inbox-copy';
import { inboxVisit } from '../../../../../lib/inbox-visit';
import { InboxKindIcon } from '../inbox-kind-icon';
import { InboxApprovalRequest } from './inbox-approval-request';

/** The decisions the card offers, in the order of its rows; Open chat comes after them. */
const DECISIONS = ['approve', 'deny'] as const;

/**
 * A bot's approval in the pane, as its card in the chat: who wants to run what,
 * the request (`InboxApprovalRequest`), and Approve or Deny, a row each,
 * through the bot's own decision endpoint. Answering
 * brings the next item; the bot's chat is the last row.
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
  const inFlight = decide.isPending
    ? (DECISIONS.find((decision) => decision === decide.variables?.decision) ?? null)
    : null;
  const answer = (decision: (typeof DECISIONS)[number]) =>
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
      sender={copy.title}
      meta={from === copy.source ? null : from}
      title={<span className="whitespace-pre-wrap">{copy.body}</span>}
      age={age}
    >
      <InboxApprovalRequest approval={approval} />
      {decide.error ? (
        <ErrorAlert
          // The edge of the box over it: a letter's is the words', a call's stands out.
          className={approval.mail ? undefined : '-mx-2.5'}
          error={decide.error}
          fallback={t('inbox.card.answerFailed')}
          onDismiss={decide.reset}
        />
      ) : null}
      <DecisionChoices
        choices={[
          {
            label:
              inFlight === 'approve' ? t('inbox.approval.approving') : t('inbox.approval.approve'),
          },
          { label: inFlight === 'deny' ? t('inbox.approval.denying') : t('inbox.approval.deny') },
          {
            label: t('inbox.approval.openChat'),
            render: <Link to="/bots/$botId" params={{ botId: approval.botId }} />,
          },
        ]}
        picked={inFlight ? DECISIONS.indexOf(inFlight) : -1}
        disabled={inFlight !== null}
        onChoose={(index) => {
          const decision = DECISIONS[index];
          if (decision) answer(decision);
        }}
      />
    </InboxMessage>
  );
}
