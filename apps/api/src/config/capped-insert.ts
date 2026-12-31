/**
 * What came of adding a row to a list that may hold only so many: `taken` when
 * what it names is there already, or its place went to another. Anything but
 * `inserted` wrote nothing.
 */
export type CappedInsertOutcome = 'inserted' | 'taken' | 'limit_reached';
