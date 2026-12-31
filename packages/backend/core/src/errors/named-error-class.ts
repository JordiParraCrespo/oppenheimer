import { AppError, type AppErrorOptions, type ErrorDefinition } from './app.error';

/** A class `namedErrorClass` builds: an `AppError` of one catalog entry. */
export type NamedAppErrorClass = new (options?: AppErrorOptions) => AppError;

/** What a helper that raises on a caller's behalf is handed: a named class, or a bare entry. */
export type AppErrorSource = ErrorDefinition | NamedAppErrorClass;

/** The error of `source`: an instance of the class, or a plain `AppError` of the entry. */
export function appErrorOf(source: AppErrorSource, options?: AppErrorOptions): AppError {
  return typeof source === 'function' ? new source(options) : new AppError(source, options);
}

const CATALOG_KEY = /^[A-Z0-9]+(?:_[A-Z0-9]+)*$/;

/**
 * A subclass of `AppError` that raises exactly `definition`, for a module that wants
 * to name one of its catalog entries as a class (`instanceof AdminNotAllowedError`).
 * The entry stays the one definition of the code, status and title, and the class adds
 * nothing to the error a plain `AppError` of it would be, so the problem document a
 * client reads is the same either way.
 *
 * Its name is the prefix and the catalog key in PascalCase, ending in `Error`
 * (`'Project'`, `'HAS_OPEN_SESSIONS'` → `ProjectHasOpenSessionsError`). Every class
 * this builds comes from the same expression, and `HttpException` copies the
 * constructor's name onto each error, so without it every one would log as the same
 * name.
 */
export function namedErrorClass(
  prefix: string,
  key: string,
  definition: ErrorDefinition,
): NamedAppErrorClass {
  if (!CATALOG_KEY.test(key)) {
    // allow(plain-error): a catalog is read as its module loads, so it stops the start, before any client
    throw new Error(`Catalog key ${JSON.stringify(key)} is not SCREAMING_SNAKE_CASE`);
  }
  const Named = class extends AppError {
    constructor(options?: AppErrorOptions) {
      super(definition, options);
    }
  };
  const words = key.split('_').map((word) => word[0] + word.slice(1).toLowerCase());
  Object.defineProperty(Named, 'name', { value: `${prefix}${words.join('')}Error` });
  return Named;
}
