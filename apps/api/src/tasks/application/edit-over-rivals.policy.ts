import { retryOnVersionConflict, VersionConflictException } from '@oppenheimer/backend-ddd';
import type { TaskWriteOutcome } from '../database/task.repository.port';
import { TaskVersionConflictError } from './task-errors.factory';

/** Each try loses only to another write that landed, so this many land in a row before one gives up. */
const EDIT_ATTEMPTS = 10;

/**
 * Lands an edit over the ones made at the same moment: `edit` reads the row,
 * changes it and writes it over the version it read, and runs again on the
 * latest row when another write got in between. So both edits hold, what is
 * checked and logged is what the row held, and none is written from a stale copy.
 *
 * A caller that named the version it read asked to be refused instead
 * (`TASKS_008`): it gets one try.
 */
export async function editOverRivals(
  subject: string,
  namedVersion: number | undefined,
  edit: () => Promise<TaskWriteOutcome>,
): Promise<void> {
  const detail = `${subject} is no longer at the version this edit was made on`;
  try {
    await retryOnVersionConflict(
      async () => {
        if ((await edit()) === 'version-conflict') throw new VersionConflictException(detail);
      },
      { attempts: namedVersion === undefined ? EDIT_ATTEMPTS : 1 },
    );
  } catch (error) {
    if (!(error instanceof VersionConflictException)) throw error;
    throw new TaskVersionConflictError({ detail, cause: error });
  }
}
