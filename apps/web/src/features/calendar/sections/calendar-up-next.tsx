import { CalendarUpNext, useNow } from '@oppenheimer/design-system-web';
import { addDays, dateFormatter, ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useCalendarItems } from '../hooks/use-calendar-items';
import { useOpenItem } from '../hooks/use-open-item';
import { useToday } from '../hooks/use-today';
import { toEntry } from '../lib/calendar-items';
import { UP_NEXT_DAYS, upNext } from '../lib/up-next';

/**
 * The rail's Up next: the next few things on the layers that are on, from
 * now through the next two weeks, whatever the view shows. Each opens what a
 * click on the grid opens, on its day. While any read loads it lists nothing, and a
 * failed read says so in its place, so it never says "nothing" before it knows;
 * scheduled automations it could not all read are said above what it lists.
 */
export function CalendarUpNextSection() {
  const { t } = useTranslation();
  const locale = useLocale();
  const today = useToday();
  const clock = new Date(useNow(60_000));
  const now = `${String(clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}`;
  const tomorrow = addDays(today, 1);
  const {
    items,
    pending,
    eventsError,
    googleError,
    tasksError,
    tasksShort,
    automationsError,
    automationsShort,
  } = useCalendarItems({
    from: today,
    to: addDays(today, UP_NEXT_DAYS),
  });
  const openItem = useOpenItem();
  const next = upNext(items, today, now);
  const dayOf = (day: string) => {
    if (day === today) return t('calendar.rail.today');
    if (day === tomorrow) return t('calendar.rail.tomorrow');
    const [y, m, d] = day.split('-').map(Number);
    return dateFormatter(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(
      new Date(y, m - 1, d),
    );
  };

  if (eventsError)
    return <ErrorAlert error={eventsError} fallback={t('calendar.grid.eventsFailed')} />;
  if (googleError)
    return <ErrorAlert error={googleError} fallback={t('calendar.grid.googleFailed')} />;
  if (tasksError)
    return <ErrorAlert error={tasksError} fallback={t('calendar.grid.tasksFailed')} />;
  if (automationsError)
    return <ErrorAlert error={automationsError} fallback={t('calendar.grid.runsFailed')} />;
  if (pending) return null;
  const upcoming = (
    <CalendarUpNext
      label={t('calendar.rail.upNext')}
      emptyLabel={t('calendar.rail.nothing')}
      entries={next.map((item) => {
        const entry = toEntry(item);
        return {
          id: item.key,
          kind: entry.kind,
          accent: entry.accent,
          title: item.title,
          when: [dayOf(item.day), item.time ?? t('calendar.grid.allDay')].join(' · '),
          source: item.account,
        };
      })}
      onOpen={(key) => {
        const item = next.find((candidate) => candidate.key === key);
        if (item) openItem(item, { onItsDay: true });
      }}
    />
  );
  // Some tasks or scheduled automations could not be read: what is listed is
  // not all, so "nothing" or a short list says so above it.
  if (!tasksShort && !automationsShort) return upcoming;
  return (
    <div className="flex flex-col gap-2">
      <ErrorAlert error={tasksShort} fallback={t('calendar.grid.tasksFailed')} />
      <ErrorAlert error={automationsShort} fallback={t('calendar.grid.runsFailed')} />
      {upcoming}
    </div>
  );
}
