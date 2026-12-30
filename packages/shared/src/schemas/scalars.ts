import { z } from 'zod';

/**
 * The string formats every contract spells, defined once and owned here.
 *
 * Zod's own `uuid`, `datetime` and `url` change what they accept between
 * releases, and a request the API took yesterday must not become a 400 because
 * of an upgrade. Each schema below states what the contract accepts; use it
 * instead of the library's format of the same name. This file imports nothing
 * but Zod, so a browser form can reach it.
 */

const CALENDAR_DATE =
  '(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))';

/** A clock time; the seconds may be left out. */
const CLOCK_TIME = '(?:[01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d(?:\\.\\d+)?)?';

/** An ISO 8601 instant in UTC (`…Z`). */
export const UTC_INSTANT_PATTERN = new RegExp(`^${CALENDAR_DATE}T(?:${CLOCK_TIME}(?:Z))$`);

/** An ISO 8601 instant whose offset is `Z` or `±hh:mm`, as RFC 3339 writes it. */
export const OFFSET_INSTANT_PATTERN = new RegExp(
  `^${CALENDAR_DATE}T(?:${CLOCK_TIME}(?:Z|([+-]\\d{2}:\\d{2})))$`,
);

/**
 * An id, in the shape Postgres prints a `uuid`. Any version and variant: a
 * stricter check would refuse ids the column holds, such as the fixed ids of
 * seeded rows.
 */
export const uuidSchema = z.guid();

/** An instant in UTC. */
export const instantSchema = z.stringFormat('datetime', UTC_INSTANT_PATTERN);

/** An instant with an offset, as RFC 3339 writes it. */
export const rfc3339InstantSchema = z.stringFormat('datetime', OFFSET_INSTANT_PATTERN);

/** An instant with an offset; the offset's colon may be left out (`+0200`). */
export const offsetInstantSchema = z.stringFormat(
  'datetime',
  new RegExp(`^${CALENDAR_DATE}T(?:${CLOCK_TIME}(?:Z|([+-]\\d{2}:?\\d{2})))$`),
);

/** A calendar day, `YYYY-MM-DD`, that is a real date. */
export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  })
  .meta({ format: 'date' });

/** The runtime's own; this package's types carry neither the DOM nor Node. */
declare const URL: new (value: string) => unknown;

function parsesAsUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

/** A URL with its scheme, kept as it was written rather than trimmed or normalised. */
export const absoluteUrlSchema = z.stringFormat('url', parsesAsUrl);
