import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useToday } from '../../../hooks/use-today';
import type { CalendarItem } from '../lib/calendar-items';

const calendar = getRouteApi('/_authenticated/plan/calendar');

/**
 * What a click on an item opens: a personal event its dialog, a task its
 * card on the board, an automation its page, a Google event its read-only
 * view. `onItsDay` also moves Day or Week to the item's day first, for an
 * item opened from outside the grid (the rail's Up next): the event dialogs
 * find their event among the days on screen.
 */
export function useOpenItem() {
  const navigate = calendar.useNavigate();
  const go = useNavigate();
  const today = useToday();
  return (item: CalendarItem, { onItsDay = false }: { onItsDay?: boolean } = {}) => {
    // The month key would win over an empty date (today), so it goes too.
    const day = <S extends { date?: string; month?: string }>(previous: S): S =>
      onItsDay
        ? { ...previous, date: item.day === today ? undefined : item.day, month: undefined }
        : previous;
    if (item.layer === 'events')
      navigate({ search: (previous) => ({ ...day(previous), event: item.id }) });
    else if (item.layer === 'tasks') go({ to: '/plan', search: { task: item.id } });
    else if (item.layer === 'automations')
      go({ to: '/automations/$automationId', params: { automationId: item.id } });
    else navigate({ search: (previous) => ({ ...day(previous), google: item.id }) });
  };
}
