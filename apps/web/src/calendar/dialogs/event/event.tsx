import { getRouteApi } from '@tanstack/react-router';
import { OpenEventDialog } from './open-event';

const calendar = getRouteApi('/_authenticated/plan/calendar');

/**
 * New event and Edit event, open while the address says `?event=`: `new` (on
 * `?day=`), or a personal event's id from the month shown. Google's events
 * are read-only and never open here. Another event in the address is a fresh
 * dialog.
 */
export function EventDialog() {
  const { event: open } = calendar.useSearch();
  return open ? <OpenEventDialog key={open} open={open} /> : null;
}
