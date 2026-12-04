import { Button } from '@oppenheimer/design-system-web';
import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import { useSetSessionsMuted } from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * Mute session on an idle card: mutes the session for the reader, on every
 * device, the way a row's menu does, so the card leaves the list at the
 * click. The toast says where it went, with an Undo, since nothing on screen
 * shows it any more; a mute the API refuses puts the card back and says
 * nothing. The toast is the hook's, not `mutate`'s: the card has unmounted by
 * the time the write settles.
 */
export function InboxMuteSession({ session }: { session: Pick<SessionEntity, 'id' | 'name'> }) {
  const { t } = useTranslation();
  const setMuted = useSetSessionsMuted({
    onSuccess: ({ reason }, { muted }) => {
      if (reason || !muted) return;
      notifySuccess(
        'sessionMuted',
        { name: session.name },
        {
          label: 'undoMute',
          onClick: () => setMuted.mutate({ ids: [session.id], muted: false }),
        },
      );
    },
  });
  return (
    <Button
      variant="secondary"
      pending={setMuted.isPending}
      onClick={() => setMuted.mutate({ ids: [session.id], muted: true })}
    >
      {t('inbox.unattended.mute')}
    </Button>
  );
}
