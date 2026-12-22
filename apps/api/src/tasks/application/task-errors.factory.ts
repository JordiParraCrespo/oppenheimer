import { namedErrorClass } from '@oppenheimer/backend-core';
import { TaskErrors } from '../domain/tasks.errors';

const taskErrorClass = (key: keyof typeof TaskErrors) =>
  namedErrorClass('Task', key, TaskErrors[key]);

/**
 * The named classes of the `TaskErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const TaskNotFoundError = taskErrorClass('NOT_FOUND');
export const TaskMilestoneNotFoundError = taskErrorClass('MILESTONE_NOT_FOUND');
export const TaskProjectUnavailableError = taskErrorClass('PROJECT_UNAVAILABLE');
export const TaskSessionNotFoundError = taskErrorClass('SESSION_NOT_FOUND');
export const TaskStalePositionError = taskErrorClass('STALE_POSITION');
export const TaskMilestoneProjectMismatchError = taskErrorClass('MILESTONE_PROJECT_MISMATCH');
export const TaskVersionConflictError = taskErrorClass('VERSION_CONFLICT');
