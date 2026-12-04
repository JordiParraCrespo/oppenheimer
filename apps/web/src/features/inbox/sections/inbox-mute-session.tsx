import { Button } from '@oppenheimer/design-system-web';
import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import { useSetSessionsMuted } from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { inboxHeld } from '@/features/inbox/lib/inbox-held';
import { inboxMuteFailure } from '@/features/inbox/lib/inbox-mute-failure';

/**
 * Mute session on an idle card: mutes the session for the reader, on every
 * device, the way a row's menu does, so the card leaves the list at the
 * click, open reply and all (its hold on the deck is let go). The toast says
 * where it went, with an Undo, since nothing on screen shows it any more. The
 * card has unmounted by the time the write settles, so the toast and a
 * failure are the hook's, not `mutate`'s: a refused mute puts the card back
 * and a refused Undo leaves the session muted, and either one is kept for the
 * Inbox's pane to draw.
 */
export function InboxMuteSession({
  itemKey,
  session,
}: {
  /** The card's item, let go of on the deck when it is muted. */
  itemKey: string;
  session: Pick<SessionEntity, 'id' | 'name'>;
}) {
  const { t } = useTranslation();
  const failed = (error: Error, muted: boolean) =>
    inboxMuteFailure.set({ error, name: session.name, muted });
  const setMuted = useSetSessionsMuted({
    onSuccess: ({ reason }, { muted }) => {
      if (reason) {
        failed(reason, muted);
        return;
      }
      if (!muted) return;
      notifySuccess(
        'sessionMuted',
        { name: session.name },
        { label: 'undoMute', onClick: () => mute(false) },
      );
    },
    onError: (error, { muted }) => failed(error, muted),
  });
  const mute = (muted: boolean) => {
    inboxMuteFailure.clear();
    setMuted.mutate({ ids: [session.id], muted });
  };
  return (
    <Button
      variant="secondary"
      pending={setMuted.isPending}
      onClick={() => {
        inboxHeld.release(itemKey);
        mute(true);
      }}
    >
      {t('inbox.unattended.mute')}
    </Button>
  );
}
