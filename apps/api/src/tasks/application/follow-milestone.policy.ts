import { TaskMilestoneProjectMismatchError } from './task-errors.factory';

/** Each try loses only to another move of the milestone, so this many land in a row before one gives up. */
const FILING_ATTEMPTS = 10;

/**
 * Files a task where its milestone is: `file` reads the milestone, files the
 * task in that project and writes it, and runs again when the milestone moved
 * or was deleted in between. So the task follows it, or the next read refuses
 * a milestone that is gone.
 */
export async function followMilestone<T>(file: () => Promise<T | 'milestone-changed'>): Promise<T> {
  for (let tries = 1; tries <= FILING_ATTEMPTS; tries += 1) {
    const outcome = await file();
    if (outcome !== 'milestone-changed') return outcome;
  }
  throw new TaskMilestoneProjectMismatchError({
    detail: 'The milestone kept moving to another project while the task was being filed',
  });
}
