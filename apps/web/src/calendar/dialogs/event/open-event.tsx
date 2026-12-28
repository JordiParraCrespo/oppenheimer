import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import type { CalendarEventEntity } from '@oppenheimer/frontend-consumer';
import { QueryState } from '@oppenheimer/frontend-web';
import { getRouteApi } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NEW_EVENT } from '../../lib/calendar-search';
import { DeleteEventDialog } from '../delete-event';
import { EventEditor } from './event-editor';
import { EventFormSkeleton } from './event-form-skeleton';
import { SavedEventEditor } from './saved-event-editor';

const calendar = getRouteApi('/_authenticated/plan/calendar');

/**
 * The dialog `EventDialog` opens: it draws the placeholder and a first failure
 * for a saved event's read. Delete closes the form into the confirm, one modal
 * at a time, and keeps it mounted, so Cancel brings back everything typed.
 */
export function OpenEventDialog({
  open,
}: {
  /** `NEW_EVENT`, or the event's id. */
  open: string;
}) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState<CalendarEventEntity | null>(null);
  const navigate = calendar.useNavigate();
  const close = () =>
    navigate({
      search: (previous) => ({ ...previous, event: undefined, day: undefined, at: undefined }),
    });
  const isNew = open === NEW_EVENT;

  return (
    <>
      <Dialog open={!deleting} onOpenChange={(next) => !next && close()}>
        <DialogContent keepMounted size="form" closeLabel={t('common.close')}>
          <DialogHeader>
            <DialogTitle>
              {t(isNew ? 'calendar.event.newTitle' : 'calendar.event.editTitle')}
            </DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div className="pb-6">
              {isNew ? (
                <EventEditor event={null} />
              ) : (
                <QueryState>
                  <QueryState.Pending>
                    <EventFormSkeleton />
                  </QueryState.Pending>
                  <QueryState.Error fallback={t('calendar.event.loadFailed')} />
                  <QueryState.Data>
                    <SavedEventEditor eventId={open} onDelete={setDeleting} />
                  </QueryState.Data>
                </QueryState>
              )}
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
      {deleting ? (
        <DeleteEventDialog event={deleting} onClose={() => setDeleting(null)} onDeleted={close} />
      ) : null}
    </>
  );
}
