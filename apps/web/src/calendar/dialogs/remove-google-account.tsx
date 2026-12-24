import type { GoogleCalendarConnectionEntity } from '@oppenheimer/frontend-consumer';
import { useRemoveGoogleCalendarConnection } from '@oppenheimer/frontend-consumer/react';
import { ConfirmDialog } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** Remove a Google account from the calendar, from its row in the sidebar. */
export function RemoveGoogleAccountDialog({
  connection,
  onClose,
}: {
  connection: GoogleCalendarConnectionEntity;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const remove = useRemoveGoogleCalendarConnection({ onSuccess: onClose });

  return (
    <ConfirmDialog
      title={t('calendar.google.removeTitle', { email: connection.accountEmail })}
      description={t('calendar.google.removeDescription')}
      confirmLabel={t('calendar.google.remove')}
      pendingLabel={t('calendar.google.removing')}
      pending={remove.isPending}
      error={remove.error}
      errorFallback={t('calendar.google.removeFailed')}
      onClose={onClose}
      onConfirm={() => remove.mutate(connection.id)}
    />
  );
}
