import type { CalendarEventEntity } from '@oppenheimer/frontend-consumer';
import { useDeleteCalendarEvent } from '@oppenheimer/frontend-consumer/react';
import { ConfirmDialog } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * Delete a personal event, asked for from its Edit event dialog, which steps
 * aside for it.
 */
export function DeleteEventDialog({
  event,
  onClose,
  onDeleted,
}: {
  event: CalendarEventEntity;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteCalendarEvent({
    onSuccess: () => onDeleted(),
  });

  return (
    <ConfirmDialog
      title={t('calendar.event.deleteTitle', { title: event.title })}
      description={t('calendar.event.deleteDescription')}
      confirmLabel={t('calendar.event.delete')}
      pendingLabel={t('calendar.event.deleting')}
      pending={remove.isPending}
      error={remove.error}
      errorFallback={t('calendar.event.deleteFailed')}
      onClose={onClose}
      onConfirm={() => remove.mutate(event.id)}
    />
  );
}
