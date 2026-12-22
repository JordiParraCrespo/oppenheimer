import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { TaskErrors } from '../domain/tasks.errors';

const { classes } = namedCatalogErrors('Task', TaskErrors);

/**
 * The named classes of the `TaskErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const TaskNotFoundError = classes.NOT_FOUND;
export const TaskMilestoneNotFoundError = classes.MILESTONE_NOT_FOUND;
export const TaskProjectUnavailableError = classes.PROJECT_UNAVAILABLE;
export const TaskSessionNotFoundError = classes.SESSION_NOT_FOUND;
export const TaskStalePositionError = classes.STALE_POSITION;
export const TaskMilestoneProjectMismatchError = classes.MILESTONE_PROJECT_MISMATCH;
export const TaskVersionConflictError = classes.VERSION_CONFLICT;
