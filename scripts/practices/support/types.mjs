/** What a type says, read from its text alone: a practice has no type checker. */
import ts from 'typescript';

const { SyntaxKind } = ts;

/** `null` and `undefined`, as one of the types of a union. */
export const isNullish = (type) =>
  type.kind === SyntaxKind.UndefinedKeyword ||
  (ts.isLiteralTypeNode(type) && type.literal.kind === SyntaxKind.NullKeyword);
