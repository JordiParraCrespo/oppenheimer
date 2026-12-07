import { monthOf } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { EventDialog } from '../dialogs/event';
import { GoogleEventDialog } from '../dialogs/google-event';
import { useCalendarView } from '../hooks/use-calendar-view';
import { AgendaGrid } from '../sections/agenda-grid';
import { CalendarFilters } from '../sections/calendar-filters';
import { CalendarHeader } from '../sections/calendar-header';
import { CalendarMiniMonthSection } from '../sections/calendar-mini-month';
import { CalendarUpNextSection } from '../sections/calendar-up-next';
import { MonthGrid } from '../sections/month-grid';

/**
 * Plan's calendar: the header, the Project filter, the view the address names (a day or a week
 * on the hours, or the month), and the event dialogs the address opens: a
 * personal event's, and a Google event's read-only view. Beside Day and
 * Week, where the page is wide enough, a rail holds the month and what
 * comes next; the month view is already the month, so it has none.
 */
export function CalendarScreen() {
  const { t } = useTranslation();
  const { view, anchor } = useCalendarView();
  return (
    <div className="@container flex flex-col gap-5">
      <CalendarHeader />
      <CalendarFilters />
      {view === 'month' ? (
        <MonthGrid />
      ) : (
        <div className="flex flex-col gap-5 @4xl:grid @4xl:grid-cols-[minmax(0,1fr)_15rem] @4xl:items-start @4xl:gap-6">
          <AgendaGrid />
          <aside aria-label={t('calendar.rail.label')} className="hidden flex-col gap-6 @4xl:flex">
            <CalendarMiniMonthSection key={monthOf(anchor)} />
            <CalendarUpNextSection />
          </aside>
        </div>
      )}
      <EventDialog />
      <GoogleEventDialog />
    </div>
  );
}
