/**
 * When something happened or is due, as short as the reader needs: the time
 * alone on the reader's day, with the weekday otherwise. `today` and `other`
 * are the two formatters, made once by the caller.
 */
export function shortWhen(
  date: Date,
  now: number,
  today: Intl.DateTimeFormat,
  other: Intl.DateTimeFormat,
): string {
  return new Date(now).toDateString() === date.toDateString()
    ? today.format(date)
    : other.format(date);
}
