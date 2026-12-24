import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { useInboxMarks } from '../../../hooks/use-inbox-marks';
import { useInboxMuteFailure } from './hooks/use-inbox-mute-failure';
import { inboxMuteFailure } from './lib/inbox-mute-failure';

/** What went wrong, above the card: a refetch of the Inbox, a mark, an idle card's mute. */
export function InboxDeckAlerts({
  error,
  marks,
}: {
  error: Error | null;
  marks: ReturnType<typeof useInboxMarks>;
}) {
  const { t } = useTranslation();
  const muteFailure = useInboxMuteFailure();
  return (
    <>
      {error ? (
        <ErrorAlert error={error} fallback={t('inbox.list.failed')} className="mx-8 mt-6" />
      ) : null}
      {marks.error ? (
        <ErrorAlert
          error={marks.error}
          fallback={t('inbox.list.markFailed')}
          onDismiss={marks.dismiss}
          className="mx-8 mt-6"
        />
      ) : null}
      {muteFailure ? (
        <ErrorAlert
          error={muteFailure.error}
          fallback={t(
            muteFailure.muted ? 'inbox.unattended.muteFailed' : 'inbox.unattended.unmuteFailed',
            { name: muteFailure.name },
          )}
          onDismiss={inboxMuteFailure.clear}
          className="mx-8 mt-6"
        />
      ) : null}
    </>
  );
}
