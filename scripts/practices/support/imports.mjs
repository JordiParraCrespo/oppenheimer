/** Where the names in a file come from, and which file handles a command it sends. */
import { posix } from 'node:path';
import ts from 'typescript';

const COMMAND_OR_QUERY = /\.(command|query)\.ts$/;

/** The files beside `source` that it imports names from, by name; a package is not one. */
export function importedPaths({ fileName, statements }) {
  const paths = new Map();
  for (const { moduleSpecifier, importClause } of statements.filter(ts.isImportDeclaration)) {
    if (!moduleSpecifier.text.startsWith('.')) continue;
    const path = `${posix.join(posix.dirname(fileName), moduleSpecifier.text)}.ts`;
    for (const { name } of importClause?.namedBindings?.elements ?? []) paths.set(name.text, path);
  }
  return paths;
}

/** The names a file has as types alone: `import type { A }`, `import { type A }`, `import type A`, `import type * as A`. */
export function typesImportedBy({ statements }) {
  const clauses = statements.filter(ts.isImportDeclaration).map(({ importClause }) => importClause);
  const names = clauses.flatMap((clause) =>
    [clause, clause?.namedBindings, ...(clause?.namedBindings?.elements ?? [])]
      .filter((each) => clause?.isTypeOnly || each?.isTypeOnly)
      .map((each) => each?.name?.text),
  );
  return new Set(names);
}

/** The handler's file, from the file of a command or a query; undefined for any other file. */
export const handlerOf = (path = '') =>
  COMMAND_OR_QUERY.test(path) ? path.replace(COMMAND_OR_QUERY, '.$1-handler.ts') : undefined;
