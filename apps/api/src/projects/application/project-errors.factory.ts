import { AppError, type AppErrorOptions } from '@oppenheimer/backend-core';
import { ProjectErrors } from '../domain/projects.errors';

type ProjectErrorKey = keyof typeof ProjectErrors;
type ProjectErrorClass = new (options?: AppErrorOptions) => AppError;

/** `HAS_OPEN_SESSIONS` → `ProjectHasOpenSessionsError`: the name logs and `error.name` carry. */
function classNameOf(key: ProjectErrorKey): string {
  const words = key.split('_').map((word) => word[0] + word.slice(1).toLowerCase());
  return `Project${words.join('')}Error`;
}

/**
 * The named class of one `ProjectErrors` entry, built from the entry so the catalog stays
 * the one definition of its code, status and title: code that throws or catches it names
 * it (`instanceof ProjectNotFoundError`) instead of comparing codes, and a client reads
 * the problem document a plain `AppError` of the entry renders.
 */
function projectErrorClass(key: ProjectErrorKey): ProjectErrorClass {
  const definition = ProjectErrors[key];
  const Named = class extends AppError {
    constructor(options?: AppErrorOptions) {
      super(definition, options);
    }
  };
  // Every class this builds would otherwise be called `Named`, and
  // `HttpException` copies the constructor's name onto every error it builds.
  Object.defineProperty(Named, 'name', { value: classNameOf(key) });
  return Named;
}

export const ProjectNotFoundError = projectErrorClass('NOT_FOUND');
export const ProjectArchiveUnavailableError = projectErrorClass('ARCHIVE_UNAVAILABLE');
export const ProjectHasOpenSessionsError = projectErrorClass('HAS_OPEN_SESSIONS');
export const ProjectSlugUnavailableError = projectErrorClass('SLUG_UNAVAILABLE');
export const ProjectUnassignedFixedError = projectErrorClass('UNASSIGNED_FIXED');
export const ProjectNameReservedError = projectErrorClass('NAME_RESERVED');
