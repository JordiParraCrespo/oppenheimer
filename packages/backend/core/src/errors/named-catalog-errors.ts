import { AppError, type AppErrorOptions, type ErrorDefinition } from './app.error';
import { type NamedAppErrorClass, namedErrorClass } from './named-error-class';

/** Builds the error of a catalog entry that is only known while running. */
export type CatalogRaiser = (definition: ErrorDefinition, options?: AppErrorOptions) => AppError;

/**
 * One named class for every entry of a module's catalog, and the `raise` that builds
 * the class of an entry chosen at run time (a policy's refusal, a mapped upstream
 * status):
 *
 * ```ts
 * const { classes, raise } = namedCatalogErrors('Host', HostErrors);
 * export const HostNotFoundError = classes.NOT_FOUND;
 * ```
 *
 * An entry of another catalog has no class here, so `raise` answers it as a plain
 * `AppError` of what it was given.
 */
export function namedCatalogErrors<Key extends string>(
  prefix: string,
  catalog: Readonly<Record<Key, ErrorDefinition>>,
): { classes: Readonly<Record<Key, NamedAppErrorClass>>; raise: CatalogRaiser } {
  const keys = Object.keys(catalog) as Key[];
  const classes = Object.fromEntries(
    keys.map((key) => [key, namedErrorClass(prefix, key, catalog[key])]),
  ) as Record<Key, NamedAppErrorClass>;
  const byCode = new Map(keys.map((key) => [catalog[key].code, classes[key]]));

  return {
    classes,
    raise: (definition, options) => {
      const Named = byCode.get(definition.code);
      return Named ? new Named(options) : new AppError(definition, options);
    },
  };
}
