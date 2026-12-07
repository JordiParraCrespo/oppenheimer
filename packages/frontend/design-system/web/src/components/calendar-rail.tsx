'use client';

import { AlarmClockIcon, ChevronLeftIcon, ChevronRightIcon, CircleCheckIcon } from 'lucide-react';
import type * as React from 'react';

import { TONE_WASH, toneClass } from '../internal/calendar-tone';
import { dateFormat, type IsoDate } from '../internal/month';
import { DayNumber, MonthGrid } from '../internal/month-grid';
import { cn } from '../lib/utils';
import type { CalendarAccent, CalendarEntryKind } from './month-calendar';

/**
 * CalendarMiniMonth — the calendar rail's month (the 2026-12-07 week frame):
 * the month's name with previous and next, then its whole weeks, Monday
 * first. Today is filled red, as the week's head marks it; the days the page
 * shows (`shown`, a day or a week) sit on a band; a day with something on it
 * carries a dot under its number. A day opens on `onPickDay`.
 */
function CalendarMiniMonth({
  year,
  month,
  today,
  shown,
  marked,
  locale = 'en',
  labels = {},
  onMonthChange,
  onPickDay,
  className,
}: {
  year: number;
  /** 0 for January. */
  month: number;
  today?: IsoDate;
  /** The days the page draws, both ends included. */
  shown?: { from: IsoDate; to: IsoDate };
  /** The days with something on them. */
  marked?: ReadonlySet<IsoDate>;
  locale?: string;
  labels?: { previous?: string; next?: string };
  onMonthChange: (next: { year: number; month: number }) => void;
  onPickDay?: (date: IsoDate) => void;
  className?: string;
}) {
  const title = dateFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(year, month, 1));
  const step = (by: -1 | 1) => {
    const next = new Date(year, month + by, 1);
    onMonthChange({ year: next.getFullYear(), month: next.getMonth() });
  };
  const longDay = dateFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <section data-slot="calendar-mini-month" aria-label={title} className={cn('flex flex-col gap-1', className)}>
      <div className="flex items-center gap-1 pl-1.5">
        <span className="flex-1 text-sm font-medium text-fg">{title}</span>
        <MonthStep label={labels.previous ?? 'Previous month'} onClick={() => step(-1)}>
          <ChevronLeftIcon className="size-[15px]" aria-hidden />
        </MonthStep>
        <MonthStep label={labels.next ?? 'Next month'} onClick={() => step(1)}>
          <ChevronRightIcon className="size-[15px]" aria-hidden />
        </MonthStep>
      </div>
      <MonthGrid year={year} month={month} locale={locale} face="picker">
        {(day) => {
          const isToday = day.iso === today;
          const inShown = shown ? day.iso >= shown.from && day.iso <= shown.to : false;
          const first = shown?.from === day.iso;
          const last = shown?.to === day.iso;
          return (
            <span
              key={day.iso}
              className={cn(
                'flex justify-center',
                inShown && 'bg-selected-surface',
                first && 'rounded-l-pill',
                last && 'rounded-r-pill',
              )}
            >
              <button
                type="button"
                aria-label={longDay.format(new Date(`${day.iso}T00:00`))}
                aria-current={isToday ? 'date' : undefined}
                onClick={() => onPickDay?.(day.iso)}
                className="group/day relative rounded-pill outline-none focus-visible:outline-2 focus-visible:outline-ring"
              >
                <DayNumber
                  day={day}
                  face="picker"
                  today={false}
                  className={cn(
                    'size-8 transition-colors duration-instant ease-standard',
                    isToday ? 'bg-danger font-medium text-white' : 'group-hover/day:bg-hover-surface',
                  )}
                />
                {marked?.has(day.iso) ? (
                  <span
                    aria-hidden
                    className={cn(
                      'absolute bottom-[3px] left-1/2 size-[3px] -translate-x-1/2 rounded-pill',
                      isToday ? 'bg-white' : day.inMonth ? 'bg-fg-muted' : 'bg-fg-subtle',
                    )}
                  />
                ) : null}
              </button>
            </span>
          );
        }}
      </MonthGrid>
    </section>
  );
}

function MonthStep({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-(--control-h-sm) items-center justify-center rounded-pill text-fg-muted outline-none transition-colors duration-instant ease-standard hover:bg-hover-surface hover:text-fg focus-visible:outline-2 focus-visible:outline-ring"
    >
      {children}
    </button>
  );
}

interface UpNextEntry {
  id: string;
  kind: CalendarEntryKind;
  title: string;
  /** "Today · 2:00 PM", "Wed, Oct 28 · 10:20 AM": the caller's words. */
  when: string;
  /** Where it comes from: a Google account, a project. */
  source?: string;
  accent?: CalendarAccent;
}

/**
 * CalendarUpNext — the calendar rail's next few things (the 2026-12-07 week
 * frame): a card each, a bar of its colour down the left, its title, when,
 * and where it comes from. Each opens on `onOpen`. With nothing ahead it
 * says `emptyLabel` in one quiet line.
 */
function CalendarUpNext({
  entries,
  label = 'Up next',
  emptyLabel = 'Nothing coming up',
  onOpen,
  className,
}: {
  entries: readonly UpNextEntry[];
  label?: string;
  emptyLabel?: string;
  onOpen?: (id: string) => void;
  className?: string;
}) {
  return (
    <section data-slot="calendar-up-next" aria-label={label} className={cn('flex flex-col gap-2', className)}>
      <h2 className="px-1.5 text-sm text-fg-muted">{label}</h2>
      {entries.length === 0 ? (
        <p className="px-1.5 text-sm text-fg-subtle">{emptyLabel}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {entries.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => onOpen?.(entry.id)}
                className={cn(
                  'relative flex w-full min-w-0 flex-col gap-0.5 overflow-hidden rounded-lg border border-border-subtle bg-card py-3 pr-3 pl-5 text-left outline-none transition-colors duration-instant ease-standard hover:bg-hover-surface focus-visible:outline-2 focus-visible:outline-ring',
                  toneClass(entry),
                )}
              >
                <span aria-hidden className="absolute inset-y-3 left-2 w-[3px] rounded-pill bg-(--tone)" />
                <span className="flex min-w-0 items-center gap-1.5">
                  {entry.kind === 'task' ? (
                    <CircleCheckIcon aria-hidden className="size-3.5 shrink-0 text-(--tone)" />
                  ) : null}
                  {entry.kind === 'automation' ? (
                    <AlarmClockIcon aria-hidden className="size-3.5 shrink-0 text-(--tone)" />
                  ) : null}
                  <span className="min-w-0 truncate text-sm font-medium text-fg">{entry.title}</span>
                </span>
                <span className="figures truncate text-xs text-fg-muted">{entry.when}</span>
                {entry.source ? (
                  <span className="flex min-w-0 items-center gap-1.5 pt-0.5 text-xs text-fg-muted">
                    <span aria-hidden className={cn('size-2.5 shrink-0 rounded-[3px]', TONE_WASH.strong)} />
                    <span className="truncate">{entry.source}</span>
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export { CalendarMiniMonth, CalendarUpNext };
export type { UpNextEntry };
