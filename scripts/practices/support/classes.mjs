/** What a class says before its body. */
import ts from 'typescript';

/** What it extends, the name of another or a call as `createZodDto(…)`; undefined where that is nothing. */
export const baseOf = ({ heritageClauses = [] }) =>
  heritageClauses.find(({ token }) => token === ts.SyntaxKind.ExtendsKeyword)?.types[0].expression;
