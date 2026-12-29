import { FieldDescription } from '@oppenheimer/design-system-web';
import type { CalendarEventEntity } from '@oppenheimer/frontend-consumer';
import { useSuspenseCalendarEvents } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCalendarView } from '../../hooks/use-calendar-view';
import { EventEditor } from './event-editor';

/**
 * Edit event, in `EventDialog`'s `QueryState.Data`: the personal event the
 * address names, read from the month shown under Suspense. An event that is
 * gone when it opens says so instead of the form. Once open, the form stays:
 * an event moved out of the range shown meanwhile, or a refetch that fails,
 * does not take away what was typed.
 */
export function SavedEventEditor({
  eventId,
  onDelete,
}: {
  eventId: string;
  onDelete: (event: CalendarEventEntity) => void;
}) {
  const { t } = useTranslation();
  const { range } = useCalendarView();
  const { data: found, error } = useSuspenseCalendarEvents(
    range,
    (rows) => rows.find((row) => row.id === eventId) ?? null,
  );
  const [last, setLast] = useState(found);
  if (found && found !== last) setLast(found);
  const event = found ?? (last?.id === eventId ? last : null);

  return (
    <>
      <ErrorAlert error={error} fallback={t('calendar.event.loadFailed')} />
      {event ? (
        <EventEditor key={event.id} event={event} onDelete={onDelete} />
      ) : (
        <FieldDescription>{t('calendar.event.gone')}</FieldDescription>
      )}
    </>
  );
}
