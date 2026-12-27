/** What the decorators of a class, a method or a field say. */
import ts from 'typescript';
import { calledName, propertyOf } from './statements.mjs';

/** `ApiResponse`, `ApiOkResponse`: what a route answers when it works. */
export const ANSWER = /^Api(?!Problem)(\w*)Response$/;

export const decoratorCalls = (node) =>
  (ts.getDecorators(node) ?? []).map(({ expression }) => expression).filter(ts.isCallExpression);

/** The same calls, by the decorator's name. */
export const decoratorsOf = (node) =>
  new Map(decoratorCalls(node).map((call) => [calledName(call), call]));

/** What one option of `@ApiOperation({ … })` is set to, as written. */
export const optionOf = (decorator, name) =>
  propertyOf(decorator.arguments[0], name)?.initializer?.getText();
