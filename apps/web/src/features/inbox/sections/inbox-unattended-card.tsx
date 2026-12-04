import { Button, InboxMessage, InboxMessageBody } from '@oppenheimer/design-system-web';
import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { useSetSessionsMuted } from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { InboxKindIcon } from '@/features/inbox/components/inbox-kind-icon';
import { useInboxHold } from '@/features/inbox/hooks/use-inbox-hold';
import { useInboxSlot } from '@/features/inbox/hooks/use-inbox-slot';
import type { InboxCopy } from '@/features/inbox/lib/inbox-copy';
import { InboxReplyHere } from '@/features/inbox/sections/inbox-reply-here';

/**
 * A session left quiet past the deployment's threshold since its last activity
 * (a turn ending, a prompt), read or not, with two ways to move it forward. Reply here
 * opens the session on the card, streamed as its own page draws it (its chat
 * and its terminal), so you see what it did and answer it without leaving
 * the Inbox. While it is open the card holds the deck
 * (`inboxHeld`): the session going back to work takes it off the list, not
 * from under your hands; closing the reply, Done or moving on lets go. Open
 * session goes to its page, and the item stays until the session works
 * again. The dock's Done puts it away for that turn. Mute session stops the
 * session coming back here when it sits idle (and its system notifications,
 * on every device): the card leaves at the click, and the toast says where it
 * went with an Undo, since nothing on screen shows it any more. A mute the API
 * refuses puts the card back.
 */
export function InboxUnattendedCard({
  item,
  copy,
  from,
  age,
}: {
  item: Extract<InboxItem, { kind: 'unattended' }>;
  copy: InboxCopy;
  from: string;
  age: string;
}) {
  const { t } = useTranslation();
  const session = useInboxSlot('session');
  const [replying, setReplying] = useState(false);
  const sessionId = item.session.id;
  useInboxHold(item, replying);
  // The toast is the hook's, not `mutate`'s: the card leaves the list at the
  // click, so it has unmounted by the time the write settles.
  const setMuted = useSetSessionsMuted({
    onSuccess: ({ reason }, { muted }) => {
      if (reason || !muted) return;
      notifySuccess(
        'sessionMuted',
        { name: item.session.name },
        {
          label: 'undoMute',
          onClick: () => setMuted.mutate({ ids: [sessionId], muted: false }),
        },
      );
    },
  });
  return (
    <InboxMessage
      icon={<InboxKindIcon kind="unattended" />}
      sender={copy.sender}
      meta={from}
      title={copy.title}
      age={age}
    >
      <InboxMessageBody>{copy.body}</InboxMessageBody>
      <InboxReplyHere
        id={`inbox-session-chat-${item.key}`}
        slot={session ? () => session(sessionId) : null}
        open={replying}
        onOpenChange={setReplying}
        labels={{
          reply: t('inbox.unattended.reply'),
          hide: t('inbox.unattended.hideReply'),
          pane: t('inbox.unattended.chat', { name: copy.sender }),
        }}
        link={
          <>
            <Button
              variant="secondary"
              render={<Link to="/sessions/$sessionId" params={{ sessionId }} />}
            >
              {t('inbox.session.open')}
            </Button>
            <Button
              variant="secondary"
              pending={setMuted.isPending}
              onClick={() => setMuted.mutate({ ids: [sessionId], muted: true })}
            >
              {t('inbox.unattended.mute')}
            </Button>
          </>
        }
        className="overflow-hidden bg-term-bg"
      />
    </InboxMessage>
  );
}
