import {
  Button,
  InboxMessage,
  InboxMessageActions,
  InboxMessageBody,
  InboxMessageFacts,
} from '@oppenheimer/design-system-web';
import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { InboxKindIcon } from '@/features/inbox/components/inbox-kind-icon';
import type { InboxCopy } from '@/features/inbox/lib/inbox-copy';

/**
 * A WhatsApp number that dropped: its number, the reason its host gave when
 * there is one, and the way to Settings, where the code to scan is drawn. It
 * leaves the Inbox once the number is being paired again.
 */
export function InboxWhatsappCard({
  item,
  copy,
  from,
  age,
}: {
  item: Extract<InboxItem, { kind: 'whatsapp' }>;
  copy: InboxCopy;
  from: string;
  age: string;
}) {
  const { t } = useTranslation();
  const { account } = item;

  return (
    <InboxMessage
      icon={<InboxKindIcon kind="whatsapp" />}
      sender={copy.sender}
      meta={from}
      title={copy.title}
      age={age}
    >
      <InboxMessageBody>{copy.body}</InboxMessageBody>
      <InboxMessageFacts>
        {account.number ? <span>{account.number}</span> : null}
        {account.statusReason ? <span>{account.statusReason}</span> : null}
      </InboxMessageFacts>
      <InboxMessageActions>
        <Button render={<Link to="/settings/whatsapp" />}>{t('inbox.whatsapp.open')}</Button>
      </InboxMessageActions>
    </InboxMessage>
  );
}
