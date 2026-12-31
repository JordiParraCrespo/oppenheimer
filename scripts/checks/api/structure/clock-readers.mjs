/**
 * The files that read `Date.now()`, each with why `Time` is not the better
 * read there. A file is listed for reading an instant, never for arithmetic.
 */
export const CLOCK_READS = {
  'database/new-migration.ts': "a migration's name carries the epoch milliseconds",
};
