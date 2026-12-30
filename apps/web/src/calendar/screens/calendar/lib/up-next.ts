import type { CalendarItem } from './calendar-items';

/** How many things the rail lists. */
const UP_NEXT_COUNT = 4;

/** How far ahead the rail looks, in days after today. */
export const UP_NEXT_DAYS = 13;

/**
 * What comes next, soonest first: today's items that have not ended (an
 * all-day one stands all day), then the days after. A done task has nothing
 * left to come; an all-day item leads its day.
 */
export function upNext(
  items: readonly CalendarItem[],
  today: string,
  now: string,
  count = UP_NEXT_COUNT,
): CalendarItem[] {
  const ahead = items.filter((item) => {
    if (item.done) return false;
    if (item.day > today) return true;
    if (item.day < today) return false;
    if (!item.time) return true;
    return (item.end ?? item.time) > now;
  });
  return ahead
    .sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        (a.time ?? '').localeCompare(b.time ?? '') ||
        a.title.localeCompare(b.title),
    )
    .slice(0, count);
}
