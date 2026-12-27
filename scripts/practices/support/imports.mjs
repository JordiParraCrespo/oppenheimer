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

/** The handler's file, from the file of a command or a query; undefined for any other file. */
export const handlerOf = (path = '') =>
  COMMAND_OR_QUERY.test(path) ? path.replace(COMMAND_OR_QUERY, '.$1-handler.ts') : undefined;
