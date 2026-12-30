import type { CalendarEventEntity } from '@oppenheimer/frontend-consumer';
import {
  useCreateCalendarEvent,
  useUpdateCalendarEvent,
  useVoiceDictation,
} from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import type { CreateCalendarEventDto } from '@oppenheimer/shared/schemas/calendar';
import { getRouteApi } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useCalendarView } from '../../hooks/use-calendar-view';
import { addMinutes } from '../../lib/calendar-view';
import { EventForm, type EventFormValues } from './event-form';
import { eventChangesOf, eventValues } from './lib/event-changes';

const calendar = getRouteApi('/_authenticated/plan/calendar');

/**
 * The event form and its writes: a new event on `?day=` (or today) when
 * `event` is `null`, or the saved one to change, sending only what was
 * edited. Every write closes the dialog by clearing the address.
 */
export function EventEditor({
  event,
  onDelete,
}: {
  event: CalendarEventEntity | null;
  /** Delete pressed on a saved event; the dialog asks first. */
  onDelete?: (event: CalendarEventEntity) => void;
}) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const { day, at } = calendar.useSearch();
  const navigate = calendar.useNavigate();
  const { today } = useCalendarView();
  const voice = useVoiceDictation();
  const close = () =>
    navigate({
      search: (previous) => ({ ...previous, event: undefined, day: undefined, at: undefined }),
    });
  const create = useCreateCalendarEvent({ onSuccess: close });
  const update = useUpdateCalendarEvent({ onSuccess: close });
  const values: EventFormValues = event
    ? eventValues(event)
    : {
        title: '',
        notes: '',
        date: day ?? today,
        allDay: false,
        startTime: at ?? '09:00',
        endTime: at ? addMinutes(at, 30) : '10:00',
        busy: true,
      };
  const failure = create.error ?? update.error;
  const save = (input: CreateCalendarEventDto) => {
    if (!event) {
      create.mutate(input);
      return;
    }
    const changes = eventChangesOf(event, input);
    if (Object.keys(changes).length === 0) close();
    else update.mutate({ id: event.id, input: changes });
  };

  return (
    <EventForm
      values={values}
      today={today}
      voice={voice}
      pending={create.isPending || update.isPending}
      error={failure ? resolveError(failure, t('calendar.event.saveFailed')) : null}
      submitLabel={t(event ? 'calendar.event.save' : 'calendar.event.add')}
      onCancel={close}
      onDelete={event && onDelete ? () => onDelete(event) : undefined}
      onSubmit={save}
    />
  );
}
