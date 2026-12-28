import {
  Button,
  InboxMessage,
  InboxMessageActions,
  InboxMessageBody,
  InboxMessageFacts,
} from '@oppenheimer/design-system-web';
import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { useStartGmailConnection } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { InboxKindIcon } from '@/features/inbox/components/inbox-kind-icon';
import type { InboxCopy } from '@/features/inbox/lib/inbox-copy';

/**
 * A Gmail account Google stopped accepting: its address, Reconnect, which goes
 * to Google's consent page for that account, and the way to Settings.
 */
export function InboxGmailCard({
  item,
  copy,
  from,
  age,
}: {
  item: Extract<InboxItem, { kind: 'gmail' }>;
  copy: InboxCopy;
  from: string;
  age: string;
}) {
  const { t } = useTranslation();
  const reconnect = useStartGmailConnection();
  const { connection } = item;

  return (
    <InboxMessage
      icon={<InboxKindIcon kind="gmail" />}
      sender={copy.sender}
      meta={from}
      title={copy.title}
      age={age}
    >
      <InboxMessageBody>{copy.body}</InboxMessageBody>
      <InboxMessageFacts>
        <span>{connection.accountEmail}</span>
      </InboxMessageFacts>
      {reconnect.error ? (
        <ErrorAlert
          error={reconnect.error}
          fallback={t('settings.mail.startFailed')}
          onDismiss={reconnect.reset}
        />
      ) : null}
      <InboxMessageActions>
        <Button pending={reconnect.isPending} onClick={() => reconnect.mutate(connection.id)}>
          {t('settings.mail.reconnect')}
        </Button>
        <Button variant="secondary" render={<Link to="/settings/mail" />}>
          {t('inbox.gmail.open')}
        </Button>
      </InboxMessageActions>
    </InboxMessage>
  );
}
