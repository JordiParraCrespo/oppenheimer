import { CalendarMiniMonth } from '@oppenheimer/design-system-web';
import { ErrorAlert, monthGridDays, monthOf, useLocale } from '@oppenheimer/frontend-web';
import { getRouteApi } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCalendarView } from '../../hooks/use-calendar-view';
import { useCalendarItems } from './hooks/use-calendar-items';

const calendar = getRouteApi('/_authenticated/plan/calendar');

/**
 * The rail's month: it opens on the month of the day or week shown, steps
 * on its own, and dots each day the layers that are on put something on; a
 * read that fails says so under it, so a month without dots is never a guess. A
 * day opens in the view on screen. The screen keys it by the shown month,
 * so moving the page brings it back to that month.
 */
export function CalendarMiniMonthSection() {
  const { t } = useTranslation();
  const locale = useLocale();
  const navigate = calendar.useNavigate();
  const { anchor, today, range } = useCalendarView();
  const [shown, setShown] = useState(monthOf(anchor));
  const days = monthGridDays(shown);
  const { items, eventsError, googleError } = useCalendarItems({
    from: days[0],
    to: days[days.length - 1],
  });
  const [year, month] = shown.split('-').map(Number);

  return (
    <div className="flex flex-col gap-3">
      <CalendarMiniMonth
        year={year}
        month={month - 1}
        today={today}
        shown={range}
        marked={new Set(items.map((item) => item.day))}
        locale={locale}
        labels={{ previous: t('calendar.rail.previousMonth'), next: t('calendar.rail.nextMonth') }}
        onMonthChange={(next) =>
          setShown(`${next.year}-${String(next.month + 1).padStart(2, '0')}`)
        }
        onPickDay={(date) =>
          navigate({
            search: (previous) => ({ ...previous, date: date === today ? undefined : date }),
            replace: true,
          })
        }
      />
      <ErrorAlert error={eventsError} fallback={t('calendar.grid.eventsFailed')} />
      <ErrorAlert error={googleError} fallback={t('calendar.grid.googleFailed')} />
    </div>
  );
}
