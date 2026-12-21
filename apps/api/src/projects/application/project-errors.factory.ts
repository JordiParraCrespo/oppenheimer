import { namedErrorClass } from '@oppenheimer/backend-core';
import { ProjectErrors } from '../domain/projects.errors';

const projectErrorClass = (key: keyof typeof ProjectErrors) =>
  namedErrorClass('Project', key, ProjectErrors[key]);

/**
 * The named classes of the `ProjectErrors` entries this module raises: every command,
 * lookup and query here throws one of these. Each is an `AppError` of its entry and
 * nothing more, so its problem document is the one a plain `AppError` of the entry
 * renders.
 *
 * `instanceof` holds only for an error this module raised. The same codes are still
 * raised as a plain `AppError` outside it (sessions, pull requests, bots), so code that
 * handles a project failure it did not raise itself compares `error.code` with the
 * catalog entry's code, which stays the discriminator across modules.
 */
export const ProjectNotFoundError = projectErrorClass('NOT_FOUND');
export const ProjectArchiveUnavailableError = projectErrorClass('ARCHIVE_UNAVAILABLE');
export const ProjectHasOpenSessionsError = projectErrorClass('HAS_OPEN_SESSIONS');
export const ProjectSlugUnavailableError = projectErrorClass('SLUG_UNAVAILABLE');
export const ProjectUnassignedFixedError = projectErrorClass('UNASSIGNED_FIXED');
export const ProjectNameReservedError = projectErrorClass('NAME_RESERVED');
export const ProjectInvalidRepositoriesError = projectErrorClass('INVALID_REPOSITORIES');
