import type { TaskWriteOutcome } from '../database/task.repository.port';

/** Each try loses only to another edit that landed, so this many land in a row before one gives up. */
const EDIT_ATTEMPTS = 10;

/**
 * Lands an edit over the ones made at the same moment: `edit` reads the row,
 * changes it and writes it over the version it read, and runs again on the
 * latest row when another write got in between. So both edits hold, what is
 * checked and logged is what the row held, and none is written from a stale copy.
 *
 * A caller that named the version it read asked to be refused instead: it gets
 * one try.
 */
export async function editOverRivals(
  namedVersion: number | undefined,
  edit: () => Promise<TaskWriteOutcome>,
): Promise<TaskWriteOutcome> {
  const attempts = namedVersion === undefined ? EDIT_ATTEMPTS : 1;
  let outcome = await edit();
  for (let tries = 1; outcome === 'version-conflict' && tries < attempts; tries += 1) {
    outcome = await edit();
  }
  return outcome;
}
